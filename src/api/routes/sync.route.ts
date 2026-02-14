/**
 * 历史消息同步路由
 * 
 * 提供 API 接口触发历史消息的拉取和同步
 */

import { Hono } from 'hono'

import { createLogger } from '../../core/logger.js'
import { getAccount, getAllAccounts, getSyncStatus } from '../../db/index.js'
import {
    syncConversation,
    fullSync,
    incrementalSync,
    fetchMessagePage,
    fetchSessionPage,
} from '../../services/index.js'
import type { ClientManager } from '../../websocket/client.manager.js'

const logger = createLogger('Api:Sync')

export function createSyncRoutes(getClientManager: () => ClientManager | null) {
    const router = new Hono()

    /**
     * POST /api/sync/:accountId/full
     * 全量同步 - 拉取指定账号的所有会话和历史消息
     */
    router.post('/:accountId/full', async (c) => {
        const accountId = c.req.param('accountId')
        const clientManager = getClientManager()
        if (!clientManager) {
            return c.json({ error: 'ClientManager 未初始化' }, 500)
        }

        const client = clientManager.getClient(accountId)
        if (!client) {
            return c.json({ error: '账号未连接，请先启动账号' }, 400)
        }

        try {
            logger.info(`[${accountId}] 手动触发全量同步`)
            const result = await fullSync(client)
            return c.json({ success: true, ...result })
        } catch (e: any) {
            logger.error(`[${accountId}] 全量同步失败: ${e}`)
            // 检测 Token 过期错误
            const errorMsg = e.message || String(e)
            if (errorMsg.includes('code=400')) {
                return c.json({ error: 'Token 已过期，请在前端界面重启账号后重试' }, 500)
            }
            return c.json({ error: `同步失败: ${e.message}` }, 500)
        }
    })

    /**
     * POST /api/sync/:accountId/conversation/:chatId
     * 同步单个会话的历史消息
     */
    router.post('/:accountId/conversation/:chatId', async (c) => {
        const accountId = c.req.param('accountId')
        const chatId = c.req.param('chatId')
        const clientManager = getClientManager()
        if (!clientManager) {
            return c.json({ error: 'ClientManager 未初始化' }, 500)
        }

        const client = clientManager.getClient(accountId)
        if (!client) {
            return c.json({ error: '账号未连接，请先启动账号' }, 400)
        }

        try {
            logger.info(`[${accountId}] 手动同步会话 ${chatId}`)
            const inserted = await syncConversation(client, chatId)
            return c.json({ success: true, inserted })
        } catch (e: any) {
            logger.error(`[${accountId}] 同步会话 ${chatId} 失败: ${e}`)
            return c.json({ error: `同步失败: ${e.message}` }, 500)
        }
    })

    /**
     * POST /api/sync/:accountId/incremental
     * 增量同步 - 拉取最近一段时间的新消息
     * Body: { sinceMinutes?: number } 默认拉取最近 30 分钟
     */
    router.post('/:accountId/incremental', async (c) => {
        const accountId = c.req.param('accountId')
        const clientManager = getClientManager()
        if (!clientManager) {
            return c.json({ error: 'ClientManager 未初始化' }, 500)
        }

        const client = clientManager.getClient(accountId)
        if (!client) {
            return c.json({ error: '账号未连接，请先启动账号' }, 400)
        }

        try {
            const body = await c.req.json().catch(() => ({}))
            const sinceMinutes = (body as any).sinceMinutes || 30
            const sinceTime = Date.now() - sinceMinutes * 60 * 1000

            logger.info(`[${accountId}] 手动触发增量同步 (最近 ${sinceMinutes} 分钟)`)
            const totalMessages = await incrementalSync(client, sinceTime)
            return c.json({ success: true, totalMessages, sinceMinutes })
        } catch (e: any) {
            logger.error(`[${accountId}] 增量同步失败: ${e}`)
            // 检测 Token 过期错误
            const errorMsg = e.message || String(e)
            if (errorMsg.includes('code=400')) {
                return c.json({ error: 'Token 已过期，请在前端界面重启账号后重试' }, 500)
            }
            return c.json({ error: `同步失败: ${e.message}` }, 500)
        }
    })

    /**
     * GET /api/sync/:accountId/test/sessions
     * 测试接口 - 拉取会话列表（不写入数据库）
     */
    router.get('/:accountId/test/sessions', async (c) => {
        const accountId = c.req.param('accountId')
        const clientManager = getClientManager()
        if (!clientManager) {
            return c.json({ error: 'ClientManager 未初始化' }, 500)
        }

        const client = clientManager.getClient(accountId)
        if (!client) {
            return c.json({ error: '账号未连接，请先启动账号' }, 400)
        }

        try {
            logger.info(`[${accountId}] 测试拉取会话列表`)
            const result = await fetchSessionPage(client)
            return c.json({
                success: true,
                count: result.conversations.length,
                hasMore: result.hasMore,
                conversations: result.conversations.map(s => ({
                    cid: s.cid,
                    unreadCount: s.unreadCount,
                    sortIndex: s.sortIndex,
                    lastMessage: s.lastMessage?.content?.custom?.summary || '(无文本)',
                }))
            })
        } catch (e: any) {
            logger.error(`[${accountId}] 测试拉取会话列表失败: ${e}`)
            return c.json({ error: `拉取失败: ${e.message}` }, 500)
        }
    })

    /**
     * GET /api/sync/:accountId/test/messages/:chatId
     * 测试接口 - 拉取单页历史消息（不写入数据库）
     */
    router.get('/:accountId/test/messages/:chatId', async (c) => {
        const accountId = c.req.param('accountId')
        const chatId = c.req.param('chatId')
        const clientManager = getClientManager()
        if (!clientManager) {
            return c.json({ error: 'ClientManager 未初始化' }, 500)
        }

        const client = clientManager.getClient(accountId)
        if (!client) {
            return c.json({ error: '账号未连接，请先启动账号' }, 400)
        }

        try {
            logger.info(`[${accountId}] 测试拉取会话 ${chatId} 的历史消息`)
            const { messages, nextCursor } = await fetchMessagePage(client, chatId)
            return c.json({
                success: true,
                count: messages.length,
                nextCursor,
                messages: messages.map(m => ({
                    messageId: m.messageId,
                    senderId: m.senderId,
                    senderName: m.senderName,
                    content: m.content.substring(0, 100),
                    createAt: new Date(m.createAt).toLocaleString('zh-CN'),
                    readStatus: m.readStatus,
                }))
            })
        } catch (e: any) {
            logger.error(`[${accountId}] 测试拉取消息失败: ${e}`)
            return c.json({ error: `拉取失败: ${e.message}` }, 500)
        }
    })

    /**
     * GET /api/sync/:accountId/status/:chatId
     * 查看同步状态
     */
    router.get('/:accountId/status/:chatId', (c) => {
        const accountId = c.req.param('accountId')
        const chatId = c.req.param('chatId')
        const status = getSyncStatus(accountId, chatId)
        return c.json({ accountId, chatId, syncStatus: status || null })
    })

    return router
}
