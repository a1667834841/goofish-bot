/**
 * 搜索相关类型定义
 */

// 搜索参数
export interface SearchParams {
    keyword: string
    pageNumber?: number
    rowsPerPage?: number
    sortField?: string     // e.g. 'price'
    sortValue?: string     // e.g. 'asc', 'desc'
}

// 搜索结果商品
export interface SearchItem {
    itemId: string
    title: string
    picUrl: string
    picWidth: number
    picHeight: number
    price: string               // 提取后的价格字符串
    userNickName: string
    userAvatarUrl: string
    showVideoIcon: boolean
    area: string                // 地区信息
    wantCount: number           // 想要人数
    publishTime: number         // 发布时间(ms)
}

// 搜索结果
export interface SearchResult {
    items: SearchItem[]
    hasNextPage: boolean
}
