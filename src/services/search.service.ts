/**
 * 商品搜索服务
 */

import { API_ENDPOINTS, WS_CONFIG } from '../core/constants.js'
import { CookiesManager } from '../core/cookies.manager.js'
import { generateSign } from '../utils/crypto.js'
import { createLogger } from '../core/logger.js'
import type { SearchParams, SearchItem, SearchResult } from '../types/index.js'

const logger = createLogger('Svc:Search')

/**
 * 搜索商品
 */
export async function searchGoods(
    accountId: string,
    params: SearchParams
): Promise<SearchResult> {
    try {
        const cookiesStr = CookiesManager.getCookies(accountId)
        if (!cookiesStr) {
            logger.error(`[${accountId}] 无法获取 cookies`)
            return { items: [], hasNextPage: false }
        }

        const timestamp = Date.now().toString()
        const dataVal = JSON.stringify({
            pageNumber: params.pageNumber || 1,
            keyword: params.keyword,
            fromFilter: false,
            rowsPerPage: params.rowsPerPage || 30,
            sortValue: params.sortValue || '',
            sortField: params.sortField || '',
            customDistance: '',
            gps: '',
            propValueStr: {},
            customGps: '',
            searchReqFromPage: 'pcSearch',
            extraFilterValue: '{}',
            userPositionJson: '{}'
        })

        const h5Token = CookiesManager.getH5Token(accountId)
        const sign = generateSign(timestamp, h5Token, dataVal)

        const queryParams = new URLSearchParams({
            jsv: '2.7.2',
            appKey: WS_CONFIG.SIGN_APP_KEY,
            t: timestamp,
            sign,
            v: '1.0',
            type: 'originaljson',
            accountSite: 'xianyu',
            dataType: 'json',
            timeout: '20000',
            api: 'mtop.taobao.idlemtopsearch.pc.search',
            sessionOption: 'AutoLoginOnly',
            spm_cnt: 'a21ybx.search.0.0',
            spm_pre: 'a21ybx.search.searchInput.0'
        })

        const res = await fetch(`${API_ENDPOINTS.SEARCH}?${queryParams}`, {
            method: 'POST',
            headers: {
                'accept': 'application/json',
                'content-type': 'application/x-www-form-urlencoded',
                'origin': 'https://www.goofish.com',
                'referer': 'https://www.goofish.com/',
                'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
                'cookie': cookiesStr
            },
            body: `data=${encodeURIComponent(dataVal)}`
        })

        CookiesManager.handleResponseCookies(accountId, res)

        const resJson = await res.json()

        if (resJson?.ret?.some((r: string) => r.includes('SUCCESS'))) {
            const data = resJson.data || {}
            const resultList = data.resultList || []
            const resultInfo = data.resultInfo || {}

            const items: SearchItem[] = resultList.map((card: any) => {
                const main = card?.data?.item?.main || {}
                const ex = main?.exContent || {}
                const detailParams = ex?.detailParams || {}
                const args = main?.clickParam?.args || {}

                // 从 exContent.price 数组中提取价格文本
                let priceText = ''
                if (Array.isArray(ex.price)) {
                    priceText = ex.price
                        .filter((p: any) => p.type === 'integer' || p.type === 'decimal')
                        .map((p: any) => p.text)
                        .join('')
                }

                // 提取想要人数 (从 fishTags.r3.tagList 中查找 "x人想要")
                let wantNum = 0
                const tagList = ex.fishTags?.r3?.tagList || []
                for (const tag of tagList) {
                    const content = tag?.data?.content || ''
                    if (content.includes('人想要')) {
                        wantNum = parseInt(content) || 0
                        break
                    }
                }
                if (wantNum === 0 && args.wantNum) {
                    wantNum = parseInt(args.wantNum) || 0
                }

                return {
                    itemId: ex.itemId || detailParams.itemId || args.item_id || '',
                    title: ex.title || detailParams.title?.split('\n')[0] || '',
                    picUrl: (ex.picUrl || '').replace(/^http:/, 'https:'),
                    picWidth: parseInt(ex.picWidth || detailParams.picWidth || '0'),
                    picHeight: parseInt(ex.picHeight || detailParams.picHeight || '0'),
                    price: priceText || detailParams.soldPrice || args.price || '',
                    userNickName: ex.userNickName || detailParams.userNick || '',
                    userAvatarUrl: (ex.userAvatarUrl || '').replace(/^http:/, 'https:'),
                    showVideoIcon: ex.showVideoIcon || detailParams.isVideo === 'true' || false,
                    area: ex.area || '',
                    wantCount: wantNum,
                    publishTime: parseInt(args.publishTime || '0')
                }
            })

            logger.info(`[${accountId}] 搜索 "${params.keyword}" 成功，共 ${items.length} 条结果`)
            return {
                items,
                hasNextPage: resultInfo.hasNextPage || false
            }
        }

        logger.warn(`[${accountId}] 搜索失败: ${JSON.stringify(resJson?.ret)}`)
        return { items: [], hasNextPage: false }
    } catch (e) {
        logger.error(`[${accountId}] 搜索异常: ${e}`)
        return { items: [], hasNextPage: false }
    }
}
