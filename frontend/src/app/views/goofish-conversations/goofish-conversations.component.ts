import {
    Component, OnInit, OnDestroy, signal, inject,
    ChangeDetectionStrategy, ViewChild, ElementRef, ChangeDetectorRef
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { Subscription } from 'rxjs';

import { ICONS } from '../../shared/icons';
import { ConversationService, AccountService, WSPushService } from '../../core/services';
import type { Conversation, Account } from '../../core/types';

@Component({
    selector: 'app-goofish-conversations',
    imports: [LucideAngularModule, FormsModule],
    templateUrl: './goofish-conversations.html',
    styleUrl: './goofish-conversations.css',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class GoofishConversationsComponent implements OnInit, OnDestroy {
    private readonly conversationService = inject(ConversationService);
    private readonly accountService = inject(AccountService);
    private readonly wsPushService = inject(WSPushService);
    private readonly cdr = inject(ChangeDetectorRef);
    private wsSubscription: Subscription | null = null;
    readonly icons = ICONS;

    @ViewChild('messagesContainer') messagesContainer?: ElementRef<HTMLDivElement>;
    @ViewChild('messageInput') messageInput?: ElementRef<HTMLTextAreaElement>;

    conversations = signal<Conversation[]>([]);
    selectedConversation = signal<Conversation | null>(null);
    loading = signal(false);
    loadingMore = signal(false);

    // 同步状态
    syncing = signal(false);
    syncProgress = signal('');
    syncError = signal('');

    total = signal(0);
    offset = signal(0);
    hasMore = signal(true);

    loadingMoreMessages = signal(false);
    hasMoreMessages = signal(true);

    // 发送消息相关
    messageText = signal('');
    sending = signal(false);

    ngOnInit() {
        this.syncAndLoadConversations();
    }

    ngOnDestroy() {
        this.wsSubscription?.unsubscribe();
        this.wsPushService.unsubscribeConversations();
    }

    private scrollToBottom(): void {
        const el = this.messagesContainer?.nativeElement;
        if (el) {
            el.scrollTop = el.scrollHeight;
        }
    }

    private subscribeWS() {
        // 防止重复订阅
        if (this.wsSubscription) return;

        this.wsPushService.subscribeConversations(20);
        this.wsSubscription = this.wsPushService.conversations$.subscribe(async (data) => {
            // 更新对话列表
            const current = this.conversations();
            if (current.length <= 20) {
                this.conversations.set(data.conversations as Conversation[]);
            } else {
                const rest = current.slice(20);
                this.conversations.set([...(data.conversations as Conversation[]), ...rest]);
            }
            this.total.set(data.total);
            this.hasMore.set(data.conversations.length < data.total);

            // 如果有选中的对话，刷新消息
            const selected = this.selectedConversation();
            if (selected) {
                try {
                    const detail = await this.conversationService.getConversation(
                        selected.accountId, selected.chatId, 50
                    );
                    this.selectedConversation.set(detail);
                    this.cdr.detectChanges();
                    requestAnimationFrame(() => {
                        requestAnimationFrame(() => this.scrollToBottom());
                    });
                } catch { /* 忽略 */ }
            }
        });
    }

    /**
     * 同步并加载对话列表
     * 页面打开时自动调用
     */
    async syncAndLoadConversations() {
        this.syncing.set(true);
        this.syncError.set('');
        this.syncProgress.set('正在获取账号列表...');
        this.cdr.detectChanges();

        try {
            // 1. 获取所有已连接的账号
            const { accounts } = await this.accountService.getAccounts();
            const connectedAccounts = accounts.filter((a: Account) => a.status?.connected);

            if (connectedAccounts.length === 0) {
                this.syncProgress.set('没有已连接的账号');
                this.cdr.detectChanges();
            } else {
                // 2. 对每个已连接账号进行增量同步
                for (let i = 0; i < connectedAccounts.length; i++) {
                    const acc = connectedAccounts[i];
                    this.syncProgress.set(`同步账号 ${acc.nickname || acc.id} (${i + 1}/${connectedAccounts.length})...`);
                    this.cdr.detectChanges();

                    const result = await this.conversationService.syncIncremental(acc.id, 60);
                    if (!result.success) {
                        console.warn(`账号 ${acc.id} 同步失败:`, result.error);
                    }
                }
                this.syncProgress.set('同步完成，正在加载对话...');
                this.cdr.detectChanges();
            }
        } catch (e) {
            console.error('同步失败', e);
            this.syncError.set('同步失败，将加载本地数据');
            this.cdr.detectChanges();
        } finally {
            this.syncing.set(false);
        }

        // 3. 加载对话列表
        await this.loadConversations();
    }

    async loadConversations() {
        this.loading.set(true);
        this.offset.set(0);
        try {
            const res = await this.conversationService.getConversations(20, 0);
            this.conversations.set(res.conversations);
            this.total.set(res.total);
            this.hasMore.set(res.conversations.length < res.total);
            // 数据加载成功后再订阅 WebSocket，避免竞态
            this.subscribeWS();
        } catch (e) {
            console.error('加载对话列表失败', e);
        } finally {
            this.loading.set(false);
        }
    }

    async loadMoreConversations() {
        if (this.loadingMore() || !this.hasMore()) return;
        this.loadingMore.set(true);
        try {
            const newOffset = this.offset() + 20;
            const res = await this.conversationService.getConversations(20, newOffset);
            this.conversations.update(list => [...list, ...res.conversations]);
            this.offset.set(newOffset);
            this.hasMore.set(this.conversations().length < res.total);
        } catch (e) {
            console.error('加载更多对话失败', e);
        } finally {
            this.loadingMore.set(false);
        }
    }

    async openConversation(conv: Conversation) {
        try {
            const detail = await this.conversationService.getConversation(conv.accountId, conv.chatId, 50);
            this.selectedConversation.set(detail);
            this.hasMoreMessages.set((detail.messageCount || 0) > (detail.messages?.length || 0));
            this.cdr.detectChanges();
            // 等待 DOM 渲染完成后滚动
            requestAnimationFrame(() => {
                requestAnimationFrame(() => this.scrollToBottom());
            });
            await this.conversationService.markAsRead(conv.accountId, conv.chatId);
            conv.unread = 0;
        } catch (e) {
            console.error('加载对话详情失败', e);
        }
    }

    async loadMoreMessages() {
        const conv = this.selectedConversation();
        if (!conv || this.loadingMoreMessages() || !this.hasMoreMessages()) return;
        const messages = conv.messages || [];
        if (messages.length === 0) return;
        this.loadingMoreMessages.set(true);
        try {
            const firstMsgId = messages[0].id;
            const detail = await this.conversationService.getConversation(conv.accountId, conv.chatId, 50, firstMsgId);
            if (detail.messages && detail.messages.length > 0) {
                this.selectedConversation.update(c => c ? {
                    ...c, messages: [...detail.messages!, ...(c.messages || [])]
                } : null);
                this.hasMoreMessages.set(detail.messages.length === 50);
            } else {
                this.hasMoreMessages.set(false);
            }
        } catch (e) {
            console.error('加载更多消息失败', e);
        } finally {
            this.loadingMoreMessages.set(false);
        }
    }

    closeConversation() {
        this.selectedConversation.set(null);
        this.hasMoreMessages.set(true);
        this.messageText.set('');
    }

    /**
     * 发送消息
     */
    async sendMessage() {
        const text = this.messageText().trim();
        const conv = this.selectedConversation();
        if (!text || !conv) return;

        this.sending.set(true);
        try {
            await this.conversationService.sendMessage({
                accountId: conv.accountId,
                chatId: conv.chatId,
                userId: conv.userId,
                text
            });
            
            // 清空输入框
            this.messageText.set('');
            
            // 刷新对话详情以获取最新消息
            const detail = await this.conversationService.getConversation(conv.accountId, conv.chatId, 50);
            this.selectedConversation.set(detail);
            
            // 滚动到底部
            this.cdr.detectChanges();
            requestAnimationFrame(() => {
                requestAnimationFrame(() => this.scrollToBottom());
            });
        } catch (e) {
            console.error('发送消息失败', e);
        } finally {
            this.sending.set(false);
        }
    }

    /**
     * 处理消息输入框按键事件
     */
    onMessageKeydown(event: KeyboardEvent) {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            this.sendMessage();
        }
    }

    formatTime(timestamp: number): string {
        if (!timestamp) return '';
        const date = new Date(timestamp);
        const now = new Date();
        const isToday = date.toDateString() === now.toDateString();
        if (isToday) {
            return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        }
        return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
    }
}
