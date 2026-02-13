import { Component, OnInit, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { ICONS } from '../../shared/icons';
import { SearchService, AccountService } from '../../core/services';
import type { SearchItem, Account } from '../../core/types';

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

    ngOnInit() {
        this.loadAccounts();
    }

    async loadAccounts() {
        try {
            const res = await this.accountService.getAccounts();
            this.accounts.set(res.accounts);
        } catch (e) {
            console.error('加载账号列表失败', e);
        }
    }

    async doSearch(page = 1) {
        const kw = this.keyword().trim();
        if (!kw) return;

        this.loading.set(true);
        this.currentPage.set(page);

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
            } else {
                this.searchResults.set([...this.searchResults(), ...res.items]);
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
        const select = event.target as HTMLSelectElement;
        const val = select.value;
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
        if (this.hasSearched()) {
            this.doSearch();
        }
    }

    onAccountChange(event: Event) {
        const select = event.target as HTMLSelectElement;
        this.selectedAccountId.set(select.value);
    }

    loadMore() {
        this.doSearch(this.currentPage() + 1);
    }

    getSortValue(): string {
        const sf = this.sortField();
        const sv = this.sortValue();
        if (sf === 'price' && sv === 'asc') return 'price_asc';
        if (sf === 'price' && sv === 'desc') return 'price_desc';
        return '';
    }
}
