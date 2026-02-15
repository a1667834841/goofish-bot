/**
 * 消息同步服务
 * 
 * 编排历史消息拉取和存储的完整同步流程
 */

import { createLogger } from '../core/logger.js'
import { RPC_CONFIG } from '../core/constants.js'
import { db } from '../db/index.js'
import {
    fetchAllMessages,
    fetchMessagePage,
    fetchAllSessions,
    type HistoryMessage,
    type RpcConversation,
} from './message-history.service.js'
import {
    batchAddConversationMessages,
    upsertConversation,
    upsertSyncStatus,
    getSyncStatus,
    getConversation,
    updateConversationUnread,
    updateConversationAvatar,
} from '../db/index.js'
import { getCachedUserHead, fetchUserHead, fetchUserInfoBySessionId } from './user.service.js'
import type { GoofishClient } from '../websocket/client.js'
import type { AddConversationMessageParams } from '../types/index.js'

const logger = createLogger('Svc:Sync')

/**
 * 将 HistoryMessage 转换为数据库插入参数
 */
function toDbMessage(accountId: string, msg: HistoryMessage): AddConversationMessageParams {
    const myId = accountId
    const isMine = msg.senderId === myId

    return {
        accountId,
        chatId: msg.chatId,
        senderId: msg.senderId,
        senderName: msg.senderName,
        content: msg.content,
        msgTime: new Date(msg.createAt).toLocaleString('zh-CN', { hour12: false }),
        msgId: msg.messageId,
        direction: isMine ? 'out' : 'in',
    }
}

/**
 * 同步单个会话的历史消息
 */
export async function syncConversation(
    client: GoofishClient,
    chatId: string
): Promise<number> {
    const accountId = client.getAccountId()

    logger.info(`[${accountId}] 开始同步会话 ${chatId} 的历史消息`)

    // 检查同步状态
    const syncStatus = getSyncStatus(accountId, chatId)

    // 更新同步状态为进行中
    upsertSyncStatus(accountId, chatId, { syncState: 'syncing' })

    try {
        const messages = await fetchAllMessages(client, chatId)

        if (messages.length === 0) {
            logger.info(`[${accountId}] 会话 ${chatId} 没有历史消息`)
            upsertSyncStatus(accountId, chatId, {
                syncState: 'done',
                lastSyncTime: Date.now(),
            })
            return 0
        }

        // 转换并批量写入
        const dbMessages = messages.map(m => toDbMessage(accountId, m))
        const inserted = batchAddConversationMessages(dbMessages)

        // 更新同步状态
        const latestMsg = messages[0] // 最新的消息（按时间倒序）
        upsertSyncStatus(accountId, chatId, {
            syncState: 'done',
            lastSyncTime: Date.now(),
            lastMsgId: latestMsg.messageId,
        })

        // 用最新消息的发送者信息更新会话的用户名
        // 这样可以从消息历史中获取对方的昵称
        if (latestMsg.senderName && latestMsg.senderName !== '未知用户') {
            const existingConv = getConversation(accountId, chatId)
            if (existingConv) {
                // 只有当数据库里用户名还是 chatId（默认值）时才更新
                if (existingConv.user_name === chatId) {
                    const stmt = db.prepare(`
                        UPDATE conversations SET user_name = ? WHERE account_id = ? AND chat_id = ?
                    `)
                    stmt.run(latestMsg.senderName, accountId, chatId)
                    logger.debug(`[${accountId}] 会话 ${chatId} 用户名更新为: ${latestMsg.senderName}`)
                }
            }
        }

        logger.info(`[${accountId}] 会话 ${chatId} 同步完成: ${inserted} 条新消息 (总共 ${messages.length} 条)`)
        return inserted
    } catch (e) {
        logger.error(`[${accountId}] 会话 ${chatId} 同步失败: ${e}`)
        upsertSyncStatus(accountId, chatId, { syncState: 'error' })
        throw e
    }
}

/**
 * 全量同步：拉取会话列表 -> 逐个会话拉取历史消息
 */
export async function fullSync(client: GoofishClient): Promise<{ totalSessions: number; totalMessages: number }> {
    const accountId = client.getAccountId()
    logger.info(`[${accountId}] 开始全量同步...`)

    // 1. 拉取所有会话
    const sessions = await fetchAllSessions(client)
    logger.info(`[${accountId}] 全量同步: 获取到 ${sessions.length} 个会话，开始写入会话表...`)

    let totalMessages = 0

    // 2. 逐个会话同步历史消息
    for (let i = 0; i < sessions.length; i++) {
        const session = sessions[i]
        const cid = session.cid || ''
        const chatId = cid.includes('@') ? cid.split('@')[0] : cid

        if (!chatId) {
            logger.debug(`[${accountId}] 全量同步: 跳过无效会话 cid=${cid}`)
            continue
        }

        // 更新会话信息到数据库
        logger.debug(`[${accountId}] 全量同步: 处理会话 ${chatId}`)
        updateSessionInDb(accountId, session)
        
        // 只对前20个会话获取用户信息（减少请求次数）
        if (i < 20) {
            fetchAndUpdateUserInfo(accountId, chatId)
        }

        try {
            const inserted = await syncConversation(client, chatId)
            totalMessages += inserted
        } catch (e) {
            logger.error(`[${accountId}] 会话 ${chatId} 同步失败，跳过: ${e}`)
        }

        // 会话间隔
        await sleep(1000)
    }

    logger.info(`[${accountId}] 全量同步完成: ${sessions.length} 个会话, ${totalMessages} 条新消息`)
    return { totalSessions: sessions.length, totalMessages }
}

/**
 * 增量同步：只拉取断线期间的新消息
 */
export async function incrementalSync(
    client: GoofishClient,
    sinceTime: number
): Promise<number> {
    const accountId = client.getAccountId()
    logger.info(`[${accountId}] 开始增量同步 (since: ${new Date(sinceTime).toLocaleString('zh-CN')})...`)

    // 拉取最新会话列表
    const sessions = await fetchAllSessions(client)
    logger.info(`[${accountId}] 增量同步: 获取到 ${sessions.length} 个会话，开始更新会话表...`)
    let totalMessages = 0

    for (let i = 0; i < sessions.length; i++) {
        const session = sessions[i]
        const cid = session.cid || ''
        const chatId = cid.includes('@') ? cid.split('@')[0] : cid
        if (!chatId) {
            logger.debug(`[${accountId}] 增量同步: 跳过无效会话 cid=${cid}`)
            continue
        }

        // 先更新会话信息到数据库（让 /api/conversations 能看到）
        logger.debug(`[${accountId}] 增量同步: 处理会话 ${chatId}`)
        updateSessionInDb(accountId, session)
        
        // 只对前20个会话获取用户信息（减少请求次数）
        if (i < 20) {
            fetchAndUpdateUserInfo(accountId, chatId)
        }

        // 只拉取在断线期间可能有新消息的会话
        try {
            const { messages, nextCursor } = await fetchMessagePage(
                client,
                chatId,
                RPC_CONFIG.MAX_SAFE_INTEGER,
                RPC_CONFIG.DEFAULT_PAGE_SIZE
            )

            // 过滤出断线期间的消息
            const newMessages = messages.filter(m => m.createAt > sinceTime)
            if (newMessages.length === 0) continue

            const dbMessages = newMessages.map(m => toDbMessage(accountId, m))
            const inserted = batchAddConversationMessages(dbMessages)
            totalMessages += inserted

            // // 如果一页的消息都在断线期间，可能还有更多
            // if (newMessages.length === messages.length && nextCursor) {
            //     logger.info(`[${accountId}] 会话 ${chatId} 可能有更多遗漏消息，执行深度同步`)
            //     const moreInserted = await syncConversation(client, chatId)
            //     totalMessages += moreInserted
            // }

            upsertSyncStatus(accountId, chatId, {
                lastSyncTime: Date.now(),
                syncState: 'done',
            })
        } catch (e) {
            logger.error(`[${accountId}] 增量同步会话 ${chatId} 失败: ${e}`)
        }

        await sleep(1000)
    }

    // 打印当前数据库中的会话数量
    const { getConversationCount } = await import('../db/index.js')
    const dbCount = getConversationCount()
    logger.info(`[${accountId}] 增量同步完成: ${totalMessages} 条新消息, 当前数据库共有 ${dbCount} 个会话`)
    return totalMessages
}

/**
 * 更新会话信息到数据库
 * 注意：此函数用于同步场景，会话的 unread 字段会被直接替换（而不是累加）
 */
function updateSessionInDb(accountId: string, session: RpcConversation) {
    const cid = session.cid || ''
    const chatId = cid.includes('@') ? cid.split('@')[0] : cid
    
    logger.debug(`[${accountId}] updateSessionInDb: cid=${cid}, chatId=${chatId}, unreadCount=${session.unreadCount}`)
    
    if (!chatId) {
        logger.warn(`[${accountId}] updateSessionInDb: chatId 为空，跳过`)
        return
    }

    // 从会话信息中提取基本数据
    const lastMsg = session.lastMessage
    const content = lastMsg?.content?.custom?.summary || ''
    const createAt = lastMsg?.createAt || session.sortIndex || Date.now()
    const unreadCount = session.unreadCount || 0

    // 检查会话是否已存在
    const existing = getConversation(accountId, chatId)

    // 尝试从缓存获取用户头像和昵称
    const cachedUser = getCachedUserHead(chatId)
    const userName = cachedUser?.displayName || chatId
    const userAvatar = cachedUser?.avatar

    if (existing) {
        // 已存在：只更新基本信息，用直接替换而非累加
        const stmt = db.prepare(`
            UPDATE conversations SET
                user_name = ?,
                user_avatar = COALESCE(?, user_avatar),
                last_message = ?,
                last_time = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE account_id = ? AND chat_id = ?
        `)
        stmt.run(userName, userAvatar, content, createAt, accountId, chatId)
        // 单独更新未读数（直接替换）
        updateConversationUnread(accountId, chatId, unreadCount)
    } else {
        // 不存在：创建新会话
        upsertConversation({
            accountId,
            chatId,
            userId: chatId,
            userName: userName,
            userAvatar: userAvatar,
            lastMessage: content,
            lastTime: createAt,
            unread: unreadCount,
        }, false)
    }
}

/**
 * 异步获取用户头像和昵称，并更新会话
 * 注意：这是异步操作，不会阻塞主同步流程
 */
async function fetchAndUpdateUserInfo(accountId: string, chatId: string) {
    try {
        // 先检查缓存
        const cached = getCachedUserHead(chatId)
        if (cached?.avatar || cached?.displayName) {
            // 缓存已有，直接更新
            if (cached.avatar || cached.displayName) {
                const stmt = db.prepare(`
                    UPDATE conversations SET 
                        user_avatar = COALESCE(?, user_avatar),
                        user_name = COALESCE(?, user_name)
                    WHERE account_id = ? AND chat_id = ?
                `)
                stmt.run(cached.avatar, cached.displayName, accountId, chatId)
            }
            return
        }
        // 缓存没有，通过会话ID查询用户信息
        const userInfo = await fetchUserInfoBySessionId(accountId, chatId)
        if (userInfo?.avatar || userInfo?.displayName) {
            const stmt = db.prepare(`
                UPDATE conversations SET 
                    user_avatar = COALESCE(?, user_avatar),
                    user_name = COALESCE(?, user_name)
                WHERE account_id = ? AND chat_id = ?
            `)
            stmt.run(userInfo.avatar, userInfo.displayName, accountId, chatId)
            logger.debug(`[${accountId}] 通过会话获取用户 ${chatId} 信息成功: ${userInfo.displayName}, avatar: ${userInfo.avatar ? '有' : '无'}`)
        }
    } catch (e) {
        logger.debug(`[${accountId}] 获取用户 ${chatId} 信息失败: ${e}`)
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
}
