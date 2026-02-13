import { Injectable, inject } from '@angular/core';

import { HttpService } from '../utils';
import type { SearchResponse } from '../types';

@Injectable({ providedIn: 'root' })
export class SearchService {
    private http = inject(HttpService);

    search(keyword: string, accountId?: string, page = 1, sortField = '', sortValue = '') {
        return this.http.get<SearchResponse>('/api/search', {
            keyword,
            accountId,
            page: page > 1 ? page : undefined,
            sortField: sortField || undefined,
            sortValue: sortValue || undefined
        });
    }
}
