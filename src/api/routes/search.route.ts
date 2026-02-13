import { Hono } from 'hono'

import { getAllAccounts } from '../../db/index.js'
import { searchGoods } from '../../services/index.js'
import type { ClientManager } from '../../websocket/client.manager.js'

export function createSearchRoutes(getClientManager: () => ClientManager | null) {
    const router = new Hono()

    // 搜索商品
    // GET /api/search?keyword=xxx&accountId=xxx&page=1&sortField=&sortValue=
    router.get('/', async (c) => {
        const keyword = c.req.query('keyword')
        if (!keyword) {
            return c.json({ error: 'keyword is required' }, 400)
        }

        let accountId = c.req.query('accountId')
        const page = parseInt(c.req.query('page') || '1')
        const pageSize = parseInt(c.req.query('pageSize') || '30')
        const sortField = c.req.query('sortField') || ''
        const sortValue = c.req.query('sortValue') || ''

        // 如果没有指定 accountId，自动使用第一个在线账号
        if (!accountId) {
            const clientManager = getClientManager()
            const accounts = getAllAccounts()
            for (const account of accounts) {
                const client = clientManager?.getClient(account.id)
                if (client && client.isConnected()) {
                    accountId = account.id
                    break
                }
            }
            if (!accountId) {
                return c.json({ error: 'No online account available' }, 400)
            }
        }

        const result = await searchGoods(accountId, {
            keyword,
            pageNumber: page,
            rowsPerPage: pageSize,
            sortField,
            sortValue
        })

        return c.json({
            items: result.items,
            hasNextPage: result.hasNextPage,
            accountId
        })
    })

    return router
}
