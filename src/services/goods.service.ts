/**
 * 商品服务
 */

import { API_ENDPOINTS, WS_CONFIG } from '../core/constants.js'
import { CookiesManager } from '../core/cookies.manager.js'
import { generateSign } from '../utils/crypto.js'
import { createLogger } from '../core/logger.js'
import { getGoodsById, isGoodsCacheExpired, upsertGoods } from '../db/index.js'
import type { GoodsItem, GoodsListResult, GoodsDetail } from '../types/index.js'

const logger = createLogger('Svc:Goods')

// 风控配置
const RISK_CONTROL = {
    MIN_REQUEST_INTERVAL: 2000,  // 最小请求间隔（毫秒）
    MAX_RETRY_TIMES: 3,          // 最大重试次数
    RETRY_DELAY: 5000,           // 重试延迟（毫秒）
    RANDOM_DELAY_MIN: 500,       // 随机延迟最小值（毫秒）
    RANDOM_DELAY_MAX: 2000       // 随机延迟最大值（毫秒）
}

// 上次请求时间
let lastRequestTime = 0

/**
 * 获取商品列表
 */
export async function fetchGoodsList(
    accountId: string,
    userId: string,
    page = 1,
    pageSize = 20
): Promise<GoodsListResult> {
    try {
        const cookiesStr = CookiesManager.getCookies(accountId)
        if (!cookiesStr) {
            logger.error(`[${accountId}] 无法获取 cookies`)
            return { items: [], nextPage: false, totalCount: 0 }
        }

        const timestamp = Date.now().toString()
        const dataVal = JSON.stringify({ userId, pageNumber: page, pageSize })
        const h5Token = CookiesManager.getH5Token(accountId)
        const sign = generateSign(timestamp, h5Token, dataVal)

        const params = new URLSearchParams({
            jsv: '2.7.2',
            appKey: WS_CONFIG.SIGN_APP_KEY,
            t: timestamp,
            sign,
            v: '1.0',
            type: 'originaljson',
            accountSite: 'xianyu',
            dataType: 'json',
            timeout: '20000',
            api: 'mtop.idle.web.xyh.item.list'
        })

        const res = await fetch(`${API_ENDPOINTS.ITEM_LIST}?${params}`, {
            method: 'POST',
            headers: {
                'accept': 'application/json',
                'content-type': 'application/x-www-form-urlencoded',
                'origin': 'https://www.goofish.com',
                'referer': 'https://www.goofish.com/',
                'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'cookie': cookiesStr
            },
            body: `data=${encodeURIComponent(dataVal)}`
        })

        CookiesManager.handleResponseCookies(accountId, res)

        const resJson = await res.json()

        if (resJson?.ret?.some((r: string) => r.includes('SUCCESS'))) {
            const data = resJson.data || {}
            const cardList = data.cardList || []

            const items: GoodsItem[] = cardList.map((card: any) => {
                const cardData = card.cardData || {}
                const detailParams = cardData.detailParams || {}
                const picInfo = cardData.picInfo || {}
                const priceInfo = cardData.priceInfo || {}

                return {
                    id: cardData.id || detailParams.itemId || '',
                    title: cardData.title || detailParams.title || '',
                    price: priceInfo.price || detailParams.soldPrice || '',
                    picUrl: picInfo.picUrl || detailParams.picUrl || '',
                    picWidth: picInfo.width || parseInt(detailParams.picWidth) || 0,
                    picHeight: picInfo.height || parseInt(detailParams.picHeight) || 0,
                    categoryId: cardData.categoryId || 0,
                    itemStatus: cardData.itemStatus ?? 0,
                    hasVideo: picInfo.hasVideo || false,
                    soldPrice: detailParams.soldPrice,
                    postInfo: detailParams.postInfo
                }
            })

            logger.info(`[${accountId}] 获取商品列表成功，共 ${items.length} 件商品`)
            return {
                items,
                nextPage: data.nextPage || false,
                totalCount: data.totalCount || items.length
            }
        }

        logger.warn(`[${accountId}] 获取商品列表失败: ${JSON.stringify(resJson?.ret)}`)
        return { items: [], nextPage: false, totalCount: 0 }
    } catch (e) {
        logger.error(`[${accountId}] 获取商品列表异常: ${e}`)
        return { items: [], nextPage: false, totalCount: 0 }
    }
}

/**
 * 根据商品ID获取商品标题（通过商品列表接口过滤）
 */
export async function getGoodsTitleById(
    accountId: string,
    userId: string,
    itemId: string
): Promise<string | null> {
    try {
        logger.info(`[${accountId}] 开始查找商品 ${itemId} 的标题`)
        
        // 获取第一页商品（通常商品在第一页）
        const result = await fetchGoodsList(accountId, userId, 1, 20)
        logger.info(`[${accountId}] 第1页获取到 ${result.items.length} 件商品`)
        logger.debug(`[${accountId}] 第1页商品ID列表: ${result.items.map(item => item.id).join(', ')}`)
        
        // 过滤出匹配的商品
        const matchedItem = result.items.find(item => item.id === itemId)
        
        if (matchedItem?.title) {
            logger.info(`[${accountId}] 找到商品 ${itemId} 的标题: ${matchedItem.title}`)
            return matchedItem.title
        }
        
        // 第一页没找到，尝试翻页（最多翻5页）
        for (let page = 2; page <= 5 && result.nextPage; page++) {
            const moreResult = await fetchGoodsList(accountId, userId, page, 20)
            logger.info(`[${accountId}] 第${page}页获取到 ${moreResult.items.length} 件商品`)
            logger.debug(`[${accountId}] 第${page}页商品ID列表: ${moreResult.items.map(item => item.id).join(', ')}`)
            
            const foundItem = moreResult.items.find(item => item.id === itemId)
            if (foundItem?.title) {
                logger.info(`[${accountId}] 在第${page}页找到商品 ${itemId} 的标题: ${foundItem.title}`)
                return foundItem.title
            }
            if (!moreResult.nextPage) {
                logger.info(`[${accountId}] 第${page}页已是最后一页，停止翻页`)
                break
            }
        }
        
        logger.warn(`[${accountId}] 未在商品列表中找到商品 ${itemId}（已搜索5页）`)
        return null
    } catch (e) {
        logger.error(`[${accountId}] 获取商品标题异常: ${e}`)
        return null
    }
}

/**
 * 随机延迟（模拟人类行为，避开风控）
 */
async function randomDelay(): Promise<void> {
    const delay = Math.random() * (RISK_CONTROL.RANDOM_DELAY_MAX - RISK_CONTROL.RANDOM_DELAY_MIN) + RISK_CONTROL.RANDOM_DELAY_MIN
    return new Promise(resolve => setTimeout(resolve, delay))
}

/**
 * 请求间隔控制
 */
async function waitForRequestInterval(): Promise<void> {
    const now = Date.now()
    const timeSinceLastRequest = now - lastRequestTime
    
    if (timeSinceLastRequest < RISK_CONTROL.MIN_REQUEST_INTERVAL) {
        const waitTime = RISK_CONTROL.MIN_REQUEST_INTERVAL - timeSinceLastRequest
        logger.debug(`请求间隔控制: 等待 ${waitTime}ms`)
        await new Promise(resolve => setTimeout(resolve, waitTime))
    }
    lastRequestTime = Date.now()
}

/**
 * 获取商品详情（带风控处理）
 * @param accountId 账号ID
 * @param itemId 商品ID
 * @param forceRefresh 是否强制刷新缓存
 * @returns 商品详情
 */
export async function fetchGoodsDetail(
    accountId: string,
    itemId: string,
    forceRefresh = false
): Promise<GoodsDetail | null> {
    // 先检查缓存
    if (!forceRefresh) {
        const cachedGoods = getGoodsById(itemId)
        if (cachedGoods && !isGoodsCacheExpired(itemId)) {
            logger.info(`[${accountId}] 使用缓存商品 ${itemId}`)
            return cachedGoods
        }
    }

    try {
        logger.info(`[${accountId}] 开始查询商品详情: ${itemId}`)

        const cookiesStr = CookiesManager.getCookies(accountId)
        if (!cookiesStr) {
            logger.error(`[${accountId}] 无法获取 cookies`)
            return null
        }

        // 风控：请求间隔控制
        await waitForRequestInterval()
        // 风控：随机延迟
        await randomDelay()

        let lastError: Error | null = null

        // 风控：重试机制
        for (let retry = 0; retry < RISK_CONTROL.MAX_RETRY_TIMES; retry++) {
            if (retry > 0) {
                logger.info(`[${accountId}] 商品详情查询失败，${RISK_CONTROL.RETRY_DELAY / 1000}s后重试 (${retry}/${RISK_CONTROL.MAX_RETRY_TIMES})`)
                await new Promise(resolve => setTimeout(resolve, RISK_CONTROL.RETRY_DELAY))
            }

            try {
                const result = await queryGoodsDetailApi(accountId, itemId, cookiesStr)
                if (result) {
                    // 确保 itemId 正确
                    result.itemId = result.itemId || itemId
                    // 保存到数据库
                    result.accountId = accountId
                    upsertGoods(result)
                    logger.info(`[${accountId}] 商品详情查询成功: ${itemId}, 标题: ${result.title}`)
                    return result
                }
            } catch (e) {
                lastError = e as Error
                logger.warn(`[${accountId}] 商品详情查询异常 (重试 ${retry + 1}): ${e}`)
            }
        }

        logger.error(`[${accountId}] 商品详情查询失败，已达最大重试次数: ${lastError?.message}`)
        return null
    } catch (e) {
        logger.error(`[${accountId}] 获取商品详情异常: ${e}`)
        return null
    }
}

/**
 * 调用商品详情API
 */
async function queryGoodsDetailApi(
    accountId: string,
    itemId: string,
    cookiesStr: string
): Promise<GoodsDetail | null> {
    const timestamp = Date.now().toString()
    const dataVal = JSON.stringify({ itemId })
    const h5Token = CookiesManager.getH5Token(accountId)
    const sign = generateSign(timestamp, h5Token, dataVal)

    const params = new URLSearchParams({
        jsv: '2.7.2',
        appKey: WS_CONFIG.SIGN_APP_KEY,
        t: timestamp,
        sign,
        v: '1.0',
        type: 'originaljson',
        accountSite: 'xianyu',
        dataType: 'json',
        timeout: '20000',
        api: 'mtop.taobao.idle.pc.detail'
    })

    const res = await fetch(`${API_ENDPOINTS.ITEM_DETAIL}?${params}`, {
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
        return parseGoodsDetailResponse(data, itemId)
    }

    logger.warn(`[${accountId}] 商品详情API返回错误: ${JSON.stringify(resJson?.ret)}`)
    return null
}

/**
 * 解析商品详情响应
 */
function parseGoodsDetailResponse(data: any, fallbackItemId: string): GoodsDetail {
    // 解析商品基本信息 (实际返回是 itemDO)
    const itemDO = data.itemDO || {}

    // 处理图片列表
    const picUrls: string[] = []
    if (itemDO.imageInfos) {
        itemDO.imageInfos.forEach((pic: any) => {
            if (pic.url) {
                picUrls.push(pic.url)
            }
        })
    }

    // 处理规格信息 (skuList)
    let specInfo = ''
    if (itemDO.skuList && itemDO.skuList.length > 0) {
        const specs: string[] = []
        itemDO.skuList.forEach((sku: any) => {
            if (sku.propertyList && sku.propertyList.length > 0) {
                const propText = sku.propertyList.map((p: any) => p.valueText).join(', ')
                // 价格为分，需要转换为元
                const priceYuan = (sku.priceInCent / 100).toFixed(2)
                specs.push(`${propText}: ¥${priceYuan} (库存:${sku.quantity})`)
            }
        })
        specInfo = specs.join('\n')
    }

    // 处理标签 (从desc中提取#标签#)
    const tags: string[] = []
    if (itemDO.desc) {
        const tagMatches = itemDO.desc.match(/#([^#]+)#/g)
        if (tagMatches) {
            tagMatches.forEach((tag: string) => {
                tags.push(tag.replace(/#/g, ''))
            })
        }
    }

    // 从desc中提取商品分类（通常在最后）
    let categoryName: string | undefined
    if (itemDO.desc) {
        const lines = itemDO.desc.split('\n')
        const lastLine = lines[lines.length - 1]?.trim()
        if (lastLine && lastLine.startsWith('#') && lastLine.endsWith('#')) {
            categoryName = lastLine.replace(/#/g, '')
        }
    }

    // 价格处理
    const price = itemDO.soldPrice || itemDO.minPrice || ''
    const originalPrice = itemDO.maxPrice && itemDO.maxPrice !== itemDO.minPrice ? itemDO.maxPrice : undefined

    return {
        itemId: itemDO.id || fallbackItemId || '',
        title: itemDO.title || '',
        description: itemDO.desc || '',
        price,
        originalPrice,
        soldPrice: itemDO.soldPrice || undefined,
        picUrls,
        itemStatus: 0, // 默认在售
        hasVideo: false, // 详情接口未返回视频信息
        specInfo: specInfo || undefined,
        tags,
        categoryName,
        updatedAt: itemDO.gmtModified || undefined
    }
}
