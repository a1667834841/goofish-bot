/**
 * 商品相关类型定义
 */

// 商品信息
export interface GoodsItem {
    id: string
    title: string
    price: string
    picUrl: string
    picWidth: number
    picHeight: number
    categoryId: number
    itemStatus: number  // 0: 在售
    hasVideo: boolean
    soldPrice?: string
    postInfo?: string
    accountId?: string
    accountNickname?: string
}

// 商品列表结果
export interface GoodsListResult {
    items: GoodsItem[]
    nextPage: boolean
    totalCount: number
}

// 商品详情（从详情接口获取）
export interface GoodsDetail {
    itemId: string           // 商品ID
    title: string            // 商品标题
    description: string      // 商品描述
    price: string            // 当前售价
    originalPrice?: string   // 原价
    soldPrice?: string       // 成交价
    picUrls: string[]        // 商品图片列表
    picWidth?: number
    picHeight?: number
    categoryId?: number
    categoryName?: string
    itemStatus: number       // 商品状态
    hasVideo: boolean
    videoUrl?: string        // 视频链接
    specInfo?: string        // 规格信息（如颜色、尺寸等）
    postInfo?: string        // 邮寄信息
    location?: string        // 所在地
    userId?: string          // 卖家用户ID
    userNickname?: string    // 卖家昵称
    viewCount?: number       // 浏览次数
    favoriteCount?: number  // 收藏次数
    commentCount?: number   // 评论次数
    shareCount?: number     // 分享次数
    tags?: string[]          // 商品标签
    createdAt?: string      // 发布时间
    updatedAt?: string      // 更新时间
    accountId?: string      // 查询的账号ID
    cachedAt?: string       // 缓存时间
}
