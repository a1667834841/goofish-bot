import { Hono } from 'hono'

import { getAllAccounts, getAccount } from '../../db/index.js'
import { fetchGoodsList, getGoodsTitleById, fetchGoodsDetail } from '../../services/index.js'
import type { ClientManager } from '../../websocket/client.manager.js'

export function createGoodsRoutes(getClientManager: () => ClientManager | null) {
    const router = new Hono()

    // 获取所有账号的商品列表（只获取在线账号）
    router.get('/', async (c) => {
        const accountId = c.req.query('accountId')
        const page = parseInt(c.req.query('page') || '1')

        if (accountId) {
            const account = getAccount(accountId)
            if (!account) {
                return c.json({ error: 'Account not found' }, 404)
            }
            const result = await fetchGoodsList(accountId, accountId, page)

            return c.json({
                items: result.items.map(item => ({ ...item, accountId })),
                nextPage: result.nextPage,
                totalCount: result.totalCount
            })
        }

        // 获取所有账号，但只处理在线的
        const accounts = getAllAccounts()
        const clientManager = getClientManager()
        const allItems: any[] = []
        let totalCount = 0

        for (const account of accounts) {
            // 检查账号是否在线
            const client = clientManager?.getClient(account.id)
            if (!client || !client.isConnected()) {
                continue // 跳过离线账号
            }

            const result = await fetchGoodsList(account.id, account.id, page)

            const itemsWithAccount = result.items.map(item => ({
                ...item,
                accountId: account.id,
                accountNickname: account.nickname
            }))
            allItems.push(...itemsWithAccount)
            totalCount += result.totalCount
        }

        return c.json({
            items: allItems,
            totalCount
        })
    })

    // 获取单个账号的商品列表
    router.get('/account/:id', async (c) => {
        const id = c.req.param('id')
        const page = parseInt(c.req.query('page') || '1')

        const account = getAccount(id)
        if (!account) {
            return c.json({ error: 'Account not found' }, 404)
        }

        const result = await fetchGoodsList(id, id, page)

        return c.json({
            items: result.items,
            nextPage: result.nextPage,
            totalCount: result.totalCount
        })
    })

    // 测试：根据商品ID获取商品标题
    router.get('/test/title', async (c) => {
        const accountId = c.req.query('accountId')
        const itemId = c.req.query('itemId')

        if (!itemId) {
            return c.json({ error: '缺少 itemId 参数' }, 400)
        }

        // 如果没传 accountId，尝试找第一个在线账号
        let targetAccountId = accountId
        if (!targetAccountId) {
            const accounts = getAllAccounts()
            const clientManager = getClientManager()
            for (const account of accounts) {
                const client = clientManager?.getClient(account.id)
                if (client?.isConnected()) {
                    targetAccountId = account.id
                    break
                }
            }
        }

        if (!targetAccountId) {
            return c.json({ error: '没有在线账号，请先登录账号' }, 400)
        }

        const title = await getGoodsTitleById(targetAccountId, targetAccountId, itemId)

        return c.json({
            accountId: targetAccountId,
            itemId,
            title,
            found: !!title
        })
    })

    // 测试：根据商品ID获取商品详情
    router.get('/test/detail', async (c) => {
        const accountId = c.req.query('accountId')
        const itemId = c.req.query('itemId')
        const forceRefresh = c.req.query('forceRefresh') === 'true'

        if (!itemId) {
            return c.json({ error: '缺少 itemId 参数' }, 400)
        }

        // 如果没传 accountId，尝试找第一个在线账号
        let targetAccountId = accountId
        if (!targetAccountId) {
            const accounts = getAllAccounts()
            const clientManager = getClientManager()
            for (const account of accounts) {
                const client = clientManager?.getClient(account.id)
                if (client?.isConnected()) {
                    targetAccountId = account.id
                    break
                }
            }
        }

        if (!targetAccountId) {
            return c.json({ error: '没有在线账号，请先登录账号' }, 400)
        }

        const goods = await fetchGoodsDetail(targetAccountId, itemId, forceRefresh)

        return c.json({
            accountId: targetAccountId,
            itemId,
            found: !!goods,
            forceRefresh,
            data: goods
        })
    })

    return router
}
