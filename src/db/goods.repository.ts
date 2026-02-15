/**
 * 商品数据仓库
 */

import { db } from './connection.js'
import { nowLocalString } from '../utils/date.js'
import type { GoodsDetail } from '../types/goods.types.js'

// 商品缓存时间（小时）
const GOODS_CACHE_HOURS = 24

/**
 * 根据商品ID获取商品详情（从缓存）
 */
export function getGoodsById(itemId: string): GoodsDetail | null {
    const row = db.prepare(
        'SELECT * FROM goods WHERE item_id = ?'
    ).get(itemId) as any

    return row ? mapRowToGoods(row) : null
}

/**
 * 检查商品是否需要更新（缓存是否过期）
 */
export function isGoodsCacheExpired(itemId: string): boolean {
    const row = db.prepare(
        'SELECT cached_at FROM goods WHERE item_id = ?'
    ).get(itemId) as { cached_at: string } | undefined

    if (!row) {
        return true // 不存在，需要创建
    }

    const cachedAt = new Date(row.cached_at)
    const now = new Date()
    const hoursDiff = (now.getTime() - cachedAt.getTime()) / (1000 * 60 * 60)

    return hoursDiff >= GOODS_CACHE_HOURS
}

/**
 * 保存或更新商品信息
 */
export function upsertGoods(goods: GoodsDetail): void {
    const now = nowLocalString()

    db.prepare(`
        INSERT INTO goods (
            item_id, title, description, price, original_price, sold_price,
            pic_urls, pic_width, pic_height, category_id, category_name,
            item_status, has_video, video_url, spec_info, post_info,
            location, user_id, user_nickname, view_count, favorite_count,
            comment_count, share_count, tags, created_at, updated_at,
            cached_at, account_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(item_id) DO UPDATE SET
            title = COALESCE(excluded.title, title),
            description = COALESCE(excluded.description, description),
            price = COALESCE(excluded.price, price),
            original_price = COALESCE(excluded.original_price, original_price),
            sold_price = COALESCE(excluded.sold_price, sold_price),
            pic_urls = COALESCE(excluded.pic_urls, pic_urls),
            pic_width = COALESCE(excluded.pic_width, pic_width),
            pic_height = COALESCE(excluded.pic_height, pic_height),
            category_id = COALESCE(excluded.category_id, category_id),
            category_name = COALESCE(excluded.category_name, category_name),
            item_status = COALESCE(excluded.item_status, item_status),
            has_video = COALESCE(excluded.has_video, has_video),
            video_url = COALESCE(excluded.video_url, video_url),
            spec_info = COALESCE(excluded.spec_info, spec_info),
            post_info = COALESCE(excluded.post_info, post_info),
            location = COALESCE(excluded.location, location),
            user_id = COALESCE(excluded.user_id, user_id),
            user_nickname = COALESCE(excluded.user_nickname, user_nickname),
            view_count = COALESCE(excluded.view_count, view_count),
            favorite_count = COALESCE(excluded.favorite_count, favorite_count),
            comment_count = COALESCE(excluded.comment_count, comment_count),
            share_count = COALESCE(excluded.share_count, share_count),
            tags = COALESCE(excluded.tags, tags),
            updated_at = excluded.updated_at,
            cached_at = excluded.cached_at,
            account_id = COALESCE(excluded.account_id, account_id)
    `).run(
        goods.itemId,
        goods.title,
        goods.description || null,
        goods.price || null,
        goods.originalPrice || null,
        goods.soldPrice || null,
        JSON.stringify(goods.picUrls || []),
        goods.picWidth || null,
        goods.picHeight || null,
        goods.categoryId || null,
        goods.categoryName || null,
        goods.itemStatus ?? 0,
        goods.hasVideo ? 1 : 0,
        goods.videoUrl || null,
        goods.specInfo || null,
        goods.postInfo || null,
        goods.location || null,
        goods.userId || null,
        goods.userNickname || null,
        goods.viewCount || 0,
        goods.favoriteCount || 0,
        goods.commentCount || 0,
        goods.shareCount || 0,
        JSON.stringify(goods.tags || []),
        goods.createdAt || null,
        goods.updatedAt || null,
        now,
        goods.accountId || null
    )
}

/**
 * 删除商品缓存
 */
export function deleteGoods(itemId: string): boolean {
    const result = db.prepare('DELETE FROM goods WHERE item_id = ?').run(itemId)
    return result.changes > 0
}

/**
 * 清理过期商品缓存
 */
export function cleanExpiredGoods(): number {
    const result = db.prepare(`
        DELETE FROM goods
        WHERE datetime(cached_at) < datetime('now', '-${GOODS_CACHE_HOURS} hours')
    `).run()
    return result.changes
}

/**
 * 获取账号下缓存的商品数量
 */
export function getGoodsCountByAccount(accountId: string): number {
    const row = db.prepare(
        'SELECT COUNT(*) as count FROM goods WHERE account_id = ?'
    ).get(accountId) as { count: number }
    return row.count
}

// 行数据映射
function mapRowToGoods(row: any): GoodsDetail {
    return {
        itemId: row.item_id,
        title: row.title,
        description: row.description,
        price: row.price,
        originalPrice: row.original_price,
        soldPrice: row.sold_price,
        picUrls: row.pic_urls ? JSON.parse(row.pic_urls) : [],
        picWidth: row.pic_width,
        picHeight: row.pic_height,
        categoryId: row.category_id,
        categoryName: row.category_name,
        itemStatus: row.item_status,
        hasVideo: !!row.has_video,
        videoUrl: row.video_url,
        specInfo: row.spec_info,
        postInfo: row.post_info,
        location: row.location,
        userId: row.user_id,
        userNickname: row.user_nickname,
        viewCount: row.view_count,
        favoriteCount: row.favorite_count,
        commentCount: row.comment_count,
        shareCount: row.share_count,
        tags: row.tags ? JSON.parse(row.tags) : [],
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        cachedAt: row.cached_at,
        accountId: row.account_id,
    }
}
