# Angular View State Cache (`CacheViewService`)

Lightweight, zero-boilerplate state persistence library for **Angular (v17–v20+)** and **Ionic** applications backed by `@ionic/storage-angular`.

`CacheViewService` preserves reactive form values (`FormControl`, `FormGroup`) and arbitrary component variables (`VariableRef`) across route navigations and full browser reloads (IndexedDB / LocalStorage / SQLite)—without requiring a heavy global state store.

## Key Features

- **Unified Reactive & Component State Snapshots:** Bind `FormControl`, entire `FormGroup` instances, and custom getter/setter closures (`VariableRef`) into a single ordered snapshot per view.
- **Automatic Persistence & Hydration:** Persists snapshots automatically via `@ionic/storage-angular` and retroactively hydrates views even if a component initializes before the underlying storage engine finishes booting (`waitUntilReady()`).
- **Deep-Cloned Variable Restoration:** Prevents unintended reference mutations by deep-cloning cached objects/arrays when restoring `VariableRef` pointers.
- **Cross-View State Transfer:** Copy matching control values between different `CacheHandler` instances using logical field labels (`copyControlPointersFrom`).
- **Clean Lifecycle Management:** Supports per-view invalidation (`deleteItem`) and full session cleanup (`dispose`) on logout.

## Installation & Setup

### 1. Install Peer Dependencies
```bash
npm install @ionic/storage-angular
```

### 2. Register `IonicStorageModule` in Your App
In standalone Angular apps (`app.config.ts`):

```typescript
import { ApplicationConfig, importProvidersFrom } from '@angular/core';
import { IonicStorageModule } from '@ionic/storage-angular';

export const appConfig: ApplicationConfig = {
  providers: [
    importProvidersFrom(IonicStorageModule.forRoot())
  ]
};
```

## Usage Example

### 1. Define Your View Keys (`CacheViews`)
Customize the `CacheViews` enum in `cache-view.service.ts` with the logical views of your application:

```typescript
export enum CacheViews {
  'search-home',
  'search-directories',
  'catalog-filters'
}
```

### 2. Bind Form Controls and Component Variables in a Component

```typescript
import { Component, OnInit, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import {
  CacheHandler,
  CacheViewService,
  CacheViews,
  VariableRef
} from './services/cache-view.service';

@Component({
  selector: 'app-movie-search',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="filterForm" (ngSubmit)="onSearch()">
      <input formControlName="query" placeholder="Search title..." />
      <select formControlName="mediaType">
        <option value="all">All</option>
        <option value="movie">Movies</option>
        <option value="tv">TV Series</option>
      </select>
      <button type="submit">Search</button>
      <button type="button" (click)="clearCache()">Reset</button>
    </form>
  `
})
export class MovieSearchComponent implements OnInit {
  private cacheService = inject(CacheViewService);
  private cacheHandler!: CacheHandler;

  // Reactive form state
  filterForm = new FormGroup({
    query: new FormControl<string>(''),
    mediaType: new FormControl<string>('all')
  });

  // Non-form component state
  currentPage = 1;
  results: any[] = [];

  async ngOnInit(): Promise<void> {
    // Optional: ensure storage is hydrated before reading snapshot values
    await this.cacheService.waitUntilReady();

    // Initialize handler and automatically restore cached values if present
    this.cacheHandler = this.cacheService.init(CacheViews['search-home'], {
      pointers: [
        this.filterForm,
        new VariableRef(
          () => this.currentPage,
          (val) => (this.currentPage = val ?? 1)
        ),
        new VariableRef(
          () => this.results,
          (val) => (this.results = val ?? [])
        )
      ]
    });

    // Optional hook executed after every cache() call
    this.cacheHandler.onCached = () => {
      console.log('View snapshot persisted');
    };
  }

  onSearch(): void {
    // Perform API call, update results/currentPage, then persist snapshot
    this.cacheHandler.cache();
  }

  clearCache(): void {
    CacheViewService.deleteItem(CacheViews['search-home']);
    this.filterForm.reset({ query: '', mediaType: 'all' });
    this.currentPage = 1;
    this.results = [];
  }
}
```

### 3. Clear All Cached Views on Logout

```typescript
logout(): void {
  this.cacheService.dispose();
}
```

## API Overview

| Class / Method | Description |
| :--- | :--- |
| `CacheViewService.init(view, params)` | Creates or retrieves a `CacheHandler` for `view`, binds `FormControl`/`FormGroup`/`VariableRef` pointers, and restores cached values. |
| `CacheViewService.waitUntilReady()` | Returns a `Promise<void>` that resolves once `@ionic/storage-angular` has initialized and preloaded stored snapshots. |
| `CacheViewService.exist(view)` | Returns the active `CacheHandler` for `view` if already registered. |
| `CacheViewService.deleteItem(view)` | Removes a single view's snapshot from memory and persistent storage. |
| `CacheViewService.dispose()` | Clears all handlers, preloaded data, and persistent storage entries. |
| `CacheHandler.cache()` | Captures current pointer values in order and saves them to storage. |
| `VariableRef(getter, setter)` | Wraps arbitrary component properties so they participate in `init()` and `cache()`. |