import { Hono } from 'hono'

import { conversationStore } from '../conversation.store.js'
import { fetchUserHead, fetchUserInfoBySessionId } from '../../services/index.js'
import { getAccount, getAllAccounts, db } from '../../db/index.js'
import { createLogger } from '../../core/logger.js'

const logger = createLogger('Api:Conversations')

/**
 * 异步获取缺失用户信息（不阻塞响应）
 * 对于没有头像的会话，异步去获取用户信息
 */
async function fetchMissingUserInfo(conversations: any[]) {
    // 过滤出没有头像的会话
    const missingInfoConvs = conversations.filter(c => !c.userAvatar)
    if (missingInfoConvs.length === 0) return

    logger.debug(`发现 ${missingInfoConvs.length} 个会话缺少用户信息，异步获取中...`)

    for (const conv of missingInfoConvs) {
        try {
            const userInfo = await fetchUserInfoBySessionId(conv.accountId, conv.chatId)
            if (userInfo?.avatar || userInfo?.displayName) {
                // 更新数据库
                const stmt = db.prepare(`
                    UPDATE conversations SET 
                        user_avatar = COALESCE(?, user_avatar),
                        user_name = COALESCE(?, user_name)
                    WHERE account_id = ? AND chat_id = ?
                `)
                stmt.run(userInfo.avatar, userInfo.displayName, conv.accountId, conv.chatId)
                logger.debug(`更新用户信息: ${conv.chatId} -> ${userInfo.displayName}`)
            }
        } catch (e) {
            logger.debug(`获取用户信息失败: ${conv.chatId} - ${e}`)
        }
    }
}

export function createConversationRoutes() {
    const router = new Hono()

    // 获取对话列表（分页）
    router.get('/', (c) => {
        const limit = parseInt(c.req.query('limit') || '20')
        const offset = parseInt(c.req.query('offset') || '0')
        const { conversations, total } = conversationStore.getAll(limit, offset)
        
        // 异步获取缺失的用户信息（不阻塞响应）
        fetchMissingUserInfo(conversations)
        
        return c.json({ conversations, total, limit, offset })
    })

    // 获取单个对话详情（分页消息）
    // 路径格式: /:accountId/:chatId
    router.get('/:accountId/:chatId', (c) => {
        const accountId = c.req.param('accountId')
        const chatId = c.req.param('chatId')
        const limit = parseInt(c.req.query('limit') || '50')
        const beforeId = c.req.query('beforeId') ? parseInt(c.req.query('beforeId')!) : undefined
        const conv = conversationStore.get(accountId, chatId, limit, beforeId)
        if (!conv) {
            return c.json({ error: 'Conversation not found' }, 404)
        }
        return c.json(conv)
    })

    // 标记对话已读
    router.post('/:accountId/:chatId/read', (c) => {
        const accountId = c.req.param('accountId')
        const chatId = c.req.param('chatId')
        conversationStore.markRead(accountId, chatId)
        return c.json({ success: true })
    })

    // 获取用户头像
    router.get('/user/:userId/avatar', async (c) => {
        const userId = c.req.param('userId')
        const accountId = c.req.query('accountId')

        const accounts = accountId ? [getAccount(accountId)] : []
        if (accounts.length === 0 || !accounts[0]) {
            return c.json({ error: 'No account available' }, 400)
        }

        const account = accounts[0]
        const { userHead } = await fetchUserHead(account.id, userId)

        if (userHead) {
            return c.json(userHead)
        }
        return c.json({ error: 'Failed to fetch user info' }, 404)
    })

    return router
}
