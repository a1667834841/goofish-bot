import { Component, OnInit, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { ICONS } from '../../shared/icons';
import { SearchService, AccountService } from '../../core/services';
import type { SearchItem, Account } from '../../core/types';

const HISTORY_KEY = 'goofish_search_history';
const MAX_HISTORY = 5;

@Component({
    selector: 'app-goofish-search',
    imports: [LucideAngularModule, FormsModule],
    templateUrl: './goofish-search.html',
    styleUrl: './goofish-search.css',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class GoofishSearchComponent implements OnInit {
    private readonly searchService = inject(SearchService);
    private readonly accountService = inject(AccountService);
    readonly icons = ICONS;

    keyword = signal('');
    accounts = signal<Account[]>([]);
    selectedAccountId = signal<string>('');
    sortField = signal('');
    sortValue = signal('');
    loading = signal(false);
    searchResults = signal<SearchItem[]>([]);
    hasNextPage = signal(false);
    currentPage = signal(1);
    hasSearched = signal(false);
    usedAccountId = signal('');
    searchHistory = signal<string[]>([]);
    resultCount = signal(0);

    ngOnInit() {
        this.loadAccounts();
        this.loadHistory();
    }

    // --- 搜索历史 ---
    private loadHistory() {
        try {
            const raw = localStorage.getItem(HISTORY_KEY);
            if (raw) this.searchHistory.set(JSON.parse(raw));
        } catch { /* ignore */ }
    }

    private saveToHistory(kw: string) {
        const list = this.searchHistory().filter(h => h !== kw);
        list.unshift(kw);
        const trimmed = list.slice(0, MAX_HISTORY);
        this.searchHistory.set(trimmed);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
    }

    removeHistory(kw: string) {
        const list = this.searchHistory().filter(h => h !== kw);
        this.searchHistory.set(list);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    }

    clearHistory() {
        this.searchHistory.set([]);
        localStorage.removeItem(HISTORY_KEY);
    }

    searchFromHistory(kw: string) {
        this.keyword.set(kw);
        this.doSearch();
    }

    // --- 账号 ---
    async loadAccounts() {
        try {
            const res = await this.accountService.getAccounts();
            this.accounts.set(res.accounts);
        } catch (e) {
            console.error('加载账号列表失败', e);
        }
    }

    // --- 搜索 ---
    async doSearch(page = 1) {
        const kw = this.keyword().trim();
        if (!kw) return;

        this.loading.set(true);
        this.currentPage.set(page);

        if (page === 1) {
            this.saveToHistory(kw);
        }

        try {
            const res = await this.searchService.search(
                kw,
                this.selectedAccountId() || undefined,
                page,
                this.sortField(),
                this.sortValue()
            );
            if (page === 1) {
                this.searchResults.set(res.items);
                this.resultCount.set(res.items.length);
            } else {
                const merged = [...this.searchResults(), ...res.items];
                this.searchResults.set(merged);
                this.resultCount.set(merged.length);
            }
            this.hasNextPage.set(res.hasNextPage);
            this.hasSearched.set(true);
            this.usedAccountId.set(res.accountId);
        } catch (e) {
            console.error('搜索失败', e);
        } finally {
            this.loading.set(false);
        }
    }

    onSearchKeydown(event: KeyboardEvent) {
        if (event.key === 'Enter') {
            this.doSearch();
        }
    }

    onSortChange(event: Event) {
        const val = (event.target as HTMLSelectElement).value;
        if (val === 'price_asc') {
            this.sortField.set('price');
            this.sortValue.set('asc');
        } else if (val === 'price_desc') {
            this.sortField.set('price');
            this.sortValue.set('desc');
        } else {
            this.sortField.set('');
            this.sortValue.set('');
        }
        if (this.hasSearched()) this.doSearch();
    }

    onAccountChange(event: Event) {
        this.selectedAccountId.set((event.target as HTMLSelectElement).value);
    }

    loadMore() {
        this.doSearch(this.currentPage() + 1);
    }

    getSortValue(): string {
        const sf = this.sortField(), sv = this.sortValue();
        if (sf === 'price' && sv === 'asc') return 'price_asc';
        if (sf === 'price' && sv === 'desc') return 'price_desc';
        return '';
    }

    formatTime(ts: number | undefined): string {
        if (!ts) return '';
        const now = Date.now();
        const diff = now - ts;
        const minute = 60 * 1000;
        const hour = 60 * minute;
        const day = 24 * hour;

        if (diff < minute) return '刚刚';
        if (diff < hour) return `${Math.floor(diff / minute)}分钟前`;
        if (diff < day) return `${Math.floor(diff / hour)}小时前`;
        if (diff < 7 * day) return `${Math.floor(diff / day)}天前`;

        const date = new Date(ts);
        return `${date.getMonth() + 1}-${date.getDate()}`;
    }
}
