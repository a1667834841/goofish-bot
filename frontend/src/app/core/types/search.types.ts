/**
 * 搜索相关类型定义
 */

export interface SearchItem {
    itemId: string;
    title: string;
    picUrl: string;
    picWidth: number;
    picHeight: number;
    price: string;
    userNickName: string;
    userAvatarUrl: string;
    showVideoIcon: boolean;
    area: string;
}

export interface SearchResponse {
    items: SearchItem[];
    hasNextPage: boolean;
    accountId: string;
}
