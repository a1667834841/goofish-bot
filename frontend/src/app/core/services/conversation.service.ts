import { Injectable, inject } from '@angular/core';

import { HttpService } from '../utils';
import type { Conversation, ConversationListResponse } from '../types';

export interface SyncResult {
    success: boolean;
    totalSessions?: number;
    totalMessages?: number;
    error?: string;
}

@Injectable({ providedIn: 'root' })
export class ConversationService {
    private http = inject(HttpService);

    getConversations(limit = 20, offset = 0) {
        return this.http.get<ConversationListResponse>('/api/conversations', { limit, offset });
    }

    getConversation(accountId: string, chatId: string, limit = 50, beforeId?: number) {
        const path = `/api/conversations/${encodeURIComponent(accountId)}/${encodeURIComponent(chatId)}`;
        return this.http.get<Conversation>(path, { limit, beforeId });
    }

    markAsRead(accountId: string, chatId: string) {
        const path = `/api/conversations/${encodeURIComponent(accountId)}/${encodeURIComponent(chatId)}/read`;
        return this.http.post<{ success: boolean }>(path);
    }

    /**
     * 全量同步指定账号的对话和历史消息
     */
    async syncFull(accountId: string): Promise<SyncResult> {
        try {
            const path = `/api/sync/${encodeURIComponent(accountId)}/full`;
            return await this.http.post<SyncResult>(path);
        } catch (e: unknown) {
            const err = e as { error?: { error?: string }; status?: number };
            return { success: false, error: err.error?.error || `同步失败 (${err.status})` };
        }
    }

    /**
     * 增量同步指定账号的最新消息
     */
    async syncIncremental(accountId: string, sinceMinutes = 30): Promise<SyncResult> {
        try {
            const path = `/api/sync/${encodeURIComponent(accountId)}/incremental`;
            return await this.http.post<SyncResult>(path, { sinceMinutes });
        } catch (e: unknown) {
            const err = e as { error?: { error?: string }; status?: number };
            return { success: false, error: err.error?.error || `同步失败 (${err.status})` };
        }
    }

    /**
     * 向指定会话发送文本消息
     *
     * 说明：
     * - accountId / chatId / userId 均来自 Conversation 列表/详情
     * - 后端路由为 POST /api/messages/send
     */
    sendMessage(params: { accountId: string; chatId: string; userId: string; text: string }) {
        const { accountId, chatId, userId, text } = params;
        return this.http.post<{ success: boolean }>(`/api/messages/send`, {
            accountId,
            chatId,
            toUserId: userId,
            text,
        });
    }
}
