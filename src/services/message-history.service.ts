/**
 * 历史消息拉取服务
 * 
 * 通过 WebSocket RPC 获取历史聊天消息和会话列表
 */

import { createLogger } from '../core/logger.js'
import { WS_RPC_PATHS, RPC_CONFIG } from '../core/constants.js'
import type { GoofishClient } from '../websocket/client.js'

const logger = createLogger('Svc:History')

/** 单条消息模型（来自 RPC 响应） */
export interface RpcUserMessageModel {
    readStatus: number
    message: {
        messageId: string
        createAt: number
        content: {
            custom?: {
                summary?: string
                data?: string
                type?: number
                contentType?: number
            }
        }
        sender: { uid: string; tag?: number }
        cid: string
        extension?: {
            senderUserId?: string
            sessionType?: string
            reminderTitle?: string
            [key: string]: any
        }
    }
}

/** 历史消息拉取响应 */
export interface ListMessagesResponse {
    nextCursor: number
    userMessageModels: RpcUserMessageModel[]
}

/** 会话信息（来自 RPC 响应） */
export interface RpcConversation {
    cid: string
    lastMessage?: any
    unreadCount?: number
    sortIndex?: number
    attributes?: Record<string, any>
    [key: string]: any
}

/** 会话列表响应 */
export interface ListSessionsResponse {
    conversations: RpcConversation[]
    hasMore: boolean
    nextSortIndex?: number
}

/** 解析后的历史消息 */
export interface HistoryMessage {
    messageId: string
    cid: string
    chatId: string
    senderId: string
    senderName: string
    content: string
    contentType: number
    rawData?: string
    createAt: number
    readStatus: number
}

/**
 * 解析单条 RPC 消息为 HistoryMessage
 */
function parseRpcMessage(model: RpcUserMessageModel): HistoryMessage | null {
    try {
        const msg = model.message
        if (!msg) return null

        const cid = msg.cid || ''
        const chatId = cid.includes('@') ? cid.split('@')[0] : cid

        const senderId = msg.extension?.senderUserId
            || (msg.sender?.uid?.includes('@') ? msg.sender.uid.split('@')[0] : msg.sender?.uid)
            || 'unknown'

        const senderName = msg.extension?.reminderTitle || '未知用户'

        // 解析消息内容
        let content = ''
        let contentType = 0
        let rawData: string | undefined

        const custom = msg.content?.custom
        if (custom) {
            contentType = custom.contentType || custom.type || 0
            content = custom.summary || ''
            rawData = custom.data

            // 如果 summary 为空但有 data，尝试从 data 中提取文本
            if (!content && rawData) {
                try {
                    const decoded = Buffer.from(rawData, 'base64').toString('utf-8')
                    const parsed = JSON.parse(decoded)
                    if (parsed.text?.text) {
                        content = parsed.text.text
                    } else if (typeof parsed === 'string') {
                        content = parsed
                    }
                } catch {
                    // data 不是可解析的文本格式
                }
            }
        }

        if (!content) return null

        return {
            messageId: msg.messageId,
            cid,
            chatId,
            senderId,
            senderName,
            content,
            contentType,
            rawData,
            createAt: msg.createAt,
            readStatus: model.readStatus,
        }
    } catch (e) {
        logger.debug(`解析历史消息失败: ${e}`)
        return null
    }
}

/**
 * 拉取单页历史消息
 */
export async function fetchMessagePage(
    client: GoofishClient,
    chatId: string,
    anchor: number = RPC_CONFIG.MAX_SAFE_INTEGER,
    fetchNum: number = RPC_CONFIG.DEFAULT_PAGE_SIZE
): Promise<{ messages: HistoryMessage[]; nextCursor: number }> {
    const cid = chatId.includes('@') ? chatId : `${chatId}@goofish`

    const body = await client.sendRpc(
        WS_RPC_PATHS.LIST_USER_MESSAGES,
        [cid, false, anchor, fetchNum, false]
    ) as ListMessagesResponse

    const nextCursor = body?.nextCursor || 0
    const models = body?.userMessageModels || []

    const messages: HistoryMessage[] = []
    for (const model of models) {
        const parsed = parseRpcMessage(model)
        if (parsed) {
            messages.push(parsed)
        }
    }

    logger.debug(`获取到 ${messages.length} 条历史消息 (chatId: ${chatId}, nextCursor: ${nextCursor})`)
    return { messages, nextCursor }
}

/**
 * 拉取指定会话的全部历史消息
 * 
 * @param maxPages 最大分页数，防止无限拉取（默认 50 页 = 1000 条）
 */
export async function fetchAllMessages(
    client: GoofishClient,
    chatId: string,
    maxPages = 50
): Promise<HistoryMessage[]> {
    const allMessages: HistoryMessage[] = []
    let anchor = RPC_CONFIG.MAX_SAFE_INTEGER
    let page = 0

    logger.info(`开始拉取会话 ${chatId} 的全部历史消息...`)

    while (page < maxPages) {
        const { messages, nextCursor } = await fetchMessagePage(client, chatId, anchor)

        if (messages.length === 0) {
            logger.info(`会话 ${chatId} 历史消息拉取完毕，共 ${allMessages.length} 条`)
            break
        }

        allMessages.push(...messages)
        page++

        if (!nextCursor || nextCursor === 0) {
            logger.info(`会话 ${chatId} 历史消息拉取完毕（无更多数据），共 ${allMessages.length} 条`)
            break
        }

        anchor = nextCursor
        logger.debug(`会话 ${chatId} 第 ${page} 页完成，累计 ${allMessages.length} 条，下一页 anchor: ${nextCursor}`)

        // 间隔请求，避免触发限流
        await sleep(RPC_CONFIG.FETCH_INTERVAL)
    }

    if (page >= maxPages) {
        logger.warn(`会话 ${chatId} 达到最大分页数 ${maxPages}，已获取 ${allMessages.length} 条`)
    }

    return allMessages
}

/**
 * 拉取会话列表（单页）
 */
export async function fetchSessionPage(
    client: GoofishClient,
    maxSortIndex: number = RPC_CONFIG.MAX_SAFE_INTEGER,
    pageSize: number = RPC_CONFIG.SESSION_PAGE_SIZE
): Promise<ListSessionsResponse> {
    // 尝试使用对象格式参数（新版接口可能需要）
    const body = await client.sendRpc(
        WS_RPC_PATHS.LIST_NEWEST_PAGINATION,
        { maxSortIndex, pageSize }
    )

    // 响应结构可能是数组 [conversations] 或对象
    let conversations: RpcConversation[] = []
    let hasMore = false
    let nextSortIndex: number | undefined

    if (Array.isArray(body)) {
        // 某些版本返回数组
        conversations = body
        hasMore = conversations.length >= pageSize
        if (conversations.length > 0) {
            nextSortIndex = conversations[conversations.length - 1].sortIndex
        }
    } else if (body && typeof body === 'object') {
        // 处理 userConvs 格式（新版本响应结构）
        if (body.userConvs && Array.isArray(body.userConvs)) {
            conversations = body.userConvs.map((item: any) => {
                const userConv = item.singleChatUserConversation || {}
                const chatConv = item.singleChatConversation || {}
                const lastMsg = userConv.lastMessage?.message || {}
                
                // 从 cid 提取 chatId（格式："58388706514@goofish"）
                const rawCid = lastMsg.cid || ''
                const cid = rawCid.includes('@') ? rawCid.split('@')[0] : rawCid
                
                return {
                    cid,
                    lastMessage: lastMsg,
                    unreadCount: userConv.redPoint || 0,
                    sortIndex: userConv.modifyTime || userConv.joinTime,
                    extension: chatConv.extension,
                    visible: userConv.visible,
                } as RpcConversation
            }).filter((c: RpcConversation) => c.cid) // 过滤掉无效会话
            
            // 判断是否有更多：如果返回数量等于 pageSize，可能还有更多
            hasMore = conversations.length >= pageSize
            
            // 使用最后一条会话的 sortIndex 作为下一页游标
            if (conversations.length > 0) {
                nextSortIndex = conversations[conversations.length - 1].sortIndex
            }
        } else {
            // 其他格式（兼容旧版本）
            conversations = body.conversations || body.conversationModels || []
            hasMore = conversations.length >= pageSize
            nextSortIndex = body.nextSortIndex || body.sortIndex
        }
        
        if (!nextSortIndex && conversations.length > 0) {
            nextSortIndex = conversations[conversations.length - 1].sortIndex
        }
    }

    logger.info(`获取到 ${conversations.length} 个会话 (hasMore: ${hasMore}, nextSortIndex: ${nextSortIndex})`)
    return { conversations, hasMore, nextSortIndex }
}

/**
 * 拉取全部会话列表
 */
export async function fetchAllSessions(
    client: GoofishClient,
    maxPages = 10
): Promise<RpcConversation[]> {
    const allSessions: RpcConversation[] = []
    let sortIndex = RPC_CONFIG.MAX_SAFE_INTEGER
    let page = 0

    logger.info(`开始拉取全部会话列表...`)

    while (page < maxPages) {
        const { conversations, hasMore, nextSortIndex } = await fetchSessionPage(client, sortIndex)

        if (conversations.length === 0) break

        allSessions.push(...conversations)
        page++

        if (!hasMore || !nextSortIndex) {
            break
        }

        sortIndex = nextSortIndex
        await sleep(RPC_CONFIG.FETCH_INTERVAL)
    }

    logger.info(`会话列表拉取完毕，共 ${allSessions.length} 个会话`)
    return allSessions
}

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
}
