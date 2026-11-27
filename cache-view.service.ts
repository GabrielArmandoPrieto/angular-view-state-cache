import { Injectable } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import { Storage } from '@ionic/storage-angular';

/**
 * Configuration contract defining the reactive controls and custom state pointers
 * managed by a {@link CacheHandler} instance.
 */
export interface CacheHandlerParameters {
  /**
   * Ordered collection of Angular reactive controls (`FormControl`, `FormGroup`)
   * and custom variable closures (`VariableRef`) whose values are serialized and restored.
   */
  pointers: (FormControl | FormGroup | VariableRef)[];
}

/**
 * Lightweight closure-based pointer wrapper that binds non-form component state
 * (such as pagination indices, active tab IDs, scroll offsets, or filter flags)
 * into the {@link CacheHandler} snapshot lifecycle.
 */
export class VariableRef {
  /** Getter invoked during `cache()` to capture the variable's current value. */
  public getValue: () => any;
  /** Setter invoked during `init()` to restore the cached value back into the component. */
  public setValue: (value: any) => any;

  constructor(getValue: () => any, setValue: (value: any) => any) {
    this.getValue = getValue;
    this.setValue = setValue;
  }
}

/**
 * Registry of logical view identifiers managed by {@link CacheViewService}.
 * Each enum member maps to a distinct storage key in persistent Ionic Storage.
 *
 * @remarks
 * Replace or extend these identifiers when adapting the service to other Angular applications.
 */
export enum CacheViews {
  'search-home',
  'search-directories',
  'search-cds',
  'directories',
  'cds'
}

/**
 * Associates a logical field name with a target {@link FormControl} when copying
 * cached control values across separate {@link CacheHandler} instances.
 */
export interface ControlIdentifier {
  /** Logical key matching an entry in `formControlEqvByLabel`. */
  name: string;
  /** Destination control that will receive the cached value. */
  control: FormControl;
}

/**
 * Encapsulates view-specific state snapshots in memory and synchronizes them
 * with persistent `@ionic/storage-angular` storage.
 *
 * Supports:
 * - Automatic extraction and restoration of `FormControl` and `FormGroup` values.
 * - Deep-cloned serialization and restoration of arbitrary component variables via {@link VariableRef}.
 * - Asynchronous hydration when persistent storage initializes after component construction.
 */
export class CacheHandler {
  /** Categorized references registered during `init()`. */
  pointers: {
    formControls: FormControl[];
    variableRef: VariableRef[];
    formGroups: FormGroup[];
  };

  /** Retains the last pointer configuration so deferred storage hydration can re-apply values. */
  private lastParameters?: CacheHandlerParameters;

  /** Ordered snapshot array storing serialized control and variable values. */
  public cacheValues: any[] = [];

  /** Optional label map enabling named lookups (`getCacheValue` / `setCacheValue`) by index. */
  public formControlEqvByLabel: string[] = [];

  /** Optional lifecycle hook invoked immediately after `cache()` persists a snapshot. */
  public onCached?: () => void;

  /**
   * @param storage Active Ionic `Storage` engine instance (may be `null` until async initialization completes).
   * @param storageKey Unique persistence key for this view's cached snapshot.
   * @param initialData Preloaded snapshot array retrieved from persistent storage, if available.
   */
  constructor(public storage: Storage | null, private storageKey: string, initialData?: any[]) {
    this.pointers = {
      formControls: [],
      variableRef: [],
      formGroups: []
    };

    if (initialData) {
      this.cacheValues = initialData;
    }
  }

  /** Indicates whether a non-empty cached snapshot exists for this handler. */
  get hasValues(): boolean {
    return this.cacheValues && this.cacheValues.length > 0;
  }

  /**
   * Registers reactive controls and variable pointers, then hydrates them with
   * previously cached values if a snapshot is already available.
   *
   * When invoked without arguments (e.g., after async storage hydration), reuses `lastParameters`.
   *
   * @param parameters Ordered list of `FormControl`, `FormGroup`, and `VariableRef` pointers to bind.
   */
  public init(parameters?: CacheHandlerParameters): void {
    if (parameters) {
      this.lastParameters = parameters;
    }

    const paramsToUse = parameters || this.lastParameters;

    this.pointers = {
      formControls: [],
      variableRef: [],
      formGroups: []
    };

    if (paramsToUse) {
      paramsToUse.pointers.forEach(n => {
        if (n instanceof FormControl) {
          this.pointers.formControls.push(n as FormControl);
        }
        else if (n instanceof FormGroup) {
          const formGroupRef = n as FormGroup;
          this.pointers.formGroups.push(formGroupRef);
          Object.keys(formGroupRef.controls).forEach(controlName => {
            this.pointers.formControls.push(formGroupRef.get(controlName) as FormControl);
          });
        }
        else if (n instanceof VariableRef) {
          this.pointers.variableRef.push(n as VariableRef);
        }
      });
    }

    // Restore cached values in exact registration order: FormControls first, then VariableRefs.
    if (this.cacheValues.length > 0) {
      let index = 0;
      this.pointers.formControls.forEach(p => {
        if (index < this.cacheValues.length) {
          p.patchValue(this.cacheValues[index++]);
        }
      });
      this.pointers.variableRef.forEach(p => {
        if (index < this.cacheValues.length) {
          const val = this.cacheValues[index++];
          if (val != null) {
            // Deep-clone object/array references to prevent unintended in-place mutations.
            p.setValue(JSON.parse(JSON.stringify(val)));
          }
          else {
            p.setValue(undefined);
          }
        }
      });
    }
  }

  /**
   * Captures the current values of all registered `FormControl` and `VariableRef` pointers,
   * persists the ordered snapshot to Ionic Storage, and triggers `onCached` if defined.
   */
  public cache(): void {
    this.cacheValues = [];
    this.pointers.formControls.forEach(n => this.cacheValues.push(n.value));
    this.pointers.variableRef.forEach(n => this.cacheValues.push(n.getValue()));

    this.storage?.set(this.storageKey, this.cacheValues);
    if (this.onCached) {
      this.onCached();
    }
  }

  /**
   * Retrieves a cached value by its logical label defined in `formControlEqvByLabel`.
   *
   * @param controlName Logical field label to look up.
   * @returns The cached value or `null` if not found.
   */
  public getCacheValue(controlName: string): any {
    const i = this.formControlEqvByLabel?.findIndex(n => n === controlName);
    if (!this.cacheValues || i === -1 || i === undefined) {
      return null;
    }

    return this.cacheValues[i];
  }

  /**
   * Retrieves a cached value directly by its positional snapshot index.
   *
   * @param index Zero-based index within `cacheValues`.
   */
  public getCacheValueByIndex(index: number): any {
    if (!this.cacheValues) {
      return null;
    }
    return this.cacheValues[index];
  }

  /**
   * Updates a single cached value in memory using its logical label from `formControlEqvByLabel`.
   *
   * @param controlName Logical field label to update.
   * @param value New value to store in the snapshot array.
   */
  public setCacheValue(controlName: string, value: any): void {
    if (!this.cacheValues) {
      this.cacheValues = [];
    }
    const i = this.formControlEqvByLabel.findIndex(n => n === controlName);
    this.cacheValues[i] = value;
  }

  /**
   * Copies matching `FormControl` values from another {@link CacheHandler} instance
   * into the target controls specified by `identifiers`.
   *
   * @param item Source `CacheHandler` containing labeled control pointers.
   * @param identifiers Mapping between logical labels and destination `FormControl` instances.
   */
  public copyControlPointersFrom(item: CacheHandler, identifiers: ControlIdentifier[]): void {
    identifiers.forEach(g => {
      const pointer = item.formControlEqvByLabel
        .map((n, i) => {
          if (g.name === n) {
            return { control: g.control, value: item.pointers.formControls[i].value };
          }
          return null;
        })
        .find(n => n);

      if (pointer) {
        pointer.control.setValue(pointer.value);
      }
    });
  }
}

/**
 * Root-scoped Angular service providing persistent, multi-view UI state caching
 * backed by `@ionic/storage-angular` (IndexedDB / LocalStorage / SQLite).
 *
 * Designed to preserve reactive form inputs (`FormControl`, `FormGroup`) and arbitrary
 * component state (`VariableRef`) across route transitions and full page reloads
 * without requiring a heavy global state store.
 */
@Injectable({
  providedIn: 'root'
})
export class CacheViewService {
  /** In-memory registry of active `CacheHandler` instances keyed by view name. */
  private static handlers: { [id: string]: CacheHandler } = {};

  /** Shared underlying Ionic `Storage` instance initialized once per app lifecycle. */
  private static storageInstance: Storage | null = null;

  /** Preloaded key-value snapshots hydrated from persistent storage at startup. */
  private static preloadedData: { [key: string]: any } = {};

  /** Singleton initialization promise preventing duplicate `storage.create()` calls. */
  private static isReady: Promise<void>;

  /** Resolves either a numeric `CacheViews` enum member or string into its canonical storage key. */
  private static getKey(cacheView: CacheViews | string): string {
    if (typeof cacheView === 'number') {
      return CacheViews[cacheView];
    }
    return String(cacheView);
  }

  /**
   * Returns an existing {@link CacheHandler} for the specified view without creating one.
   *
   * @param cacheView Target view identifier.
   */
  public static exist(cacheView: CacheViews): CacheHandler {
    const key = CacheViewService.getKey(cacheView);
    return CacheViewService.handlers[key];
  }

  /**
   * Removes a view's handler from memory and deletes its persisted entry from Ionic Storage.
   *
   * @param cacheView Target view identifier to purge.
   */
  public static deleteItem(cacheView: CacheViews): void {
    const key = CacheViewService.getKey(cacheView);
    delete CacheViewService.handlers[key];
    delete CacheViewService.preloadedData[key];
    (CacheViewService.storageInstance as any)?.remove(key);
  }

  constructor(private storage: Storage) {
    if (!CacheViewService.isReady) {
      CacheViewService.isReady = this.initStorage();
    }
  }

  /**
   * Initializes Ionic Storage, preloads all persisted snapshots into memory,
   * and retroactively hydrates any handlers registered before storage became ready.
   */
  private async initStorage(): Promise<void> {
    if (!CacheViewService.storageInstance) {
      const storage = await this.storage.create();
      CacheViewService.storageInstance = storage;

      Object.keys(CacheViewService.handlers).forEach(key => {
        CacheViewService.handlers[key].storage = storage;
      });

      await storage.forEach((value, key) => {
        CacheViewService.preloadedData[key] = value;
        if (CacheViewService.handlers[key]) {
          CacheViewService.handlers[key].cacheValues = value;
          CacheViewService.handlers[key].init();
        }
      });
    }
  }

  /**
   * Awaits completion of the underlying Ionic Storage bootstrap and initial hydration.
   * Useful in route guards, resolvers, or `ngOnInit` hooks that require guaranteed storage readiness.
   */
  public async waitUntilReady(): Promise<void> {
    if (CacheViewService.isReady) {
      await CacheViewService.isReady;
    }
  }

  /**
   * Retrieves or creates the {@link CacheHandler} for a given view, binds the provided
   * form controls and `VariableRef` pointers, and restores any cached values.
   *
   * @param cacheView Logical view identifier from {@link CacheViews}.
   * @param parameters Ordered controls and variable pointers to bind and hydrate.
   * @returns The initialized {@link CacheHandler} bound to `cacheView`.
   */
  public init(cacheView: CacheViews, parameters?: CacheHandlerParameters): CacheHandler {
    const cacheViewString = CacheViewService.getKey(cacheView);

    if (!CacheViewService.handlers[cacheViewString]) {
      const initialData = CacheViewService.preloadedData[cacheViewString];

      CacheViewService.handlers[cacheViewString] = new CacheHandler(
        CacheViewService.storageInstance,
        cacheViewString,
        initialData
      );
    }

    if (CacheViewService.storageInstance) {
      CacheViewService.handlers[cacheViewString].storage = CacheViewService.storageInstance;
    }

    CacheViewService.handlers[cacheViewString].init(parameters);
    return CacheViewService.handlers[cacheViewString];
  }

  /**
   * Registers a custom pre-constructed {@link CacheHandler} only if no handler
   * is currently registered under `cacheView`.
   *
   * @param cacheView Target view identifier.
   * @param handler Custom `CacheHandler` instance to register.
   * @returns An object indicating whether a handler already existed and returning the active handler.
   */
  public insertCacheHandlerIfNotExist(
    cacheView: CacheViews,
    handler: CacheHandler
  ): { existPreviously: boolean; handler: CacheHandler } {
    const cacheViewString = CacheViewService.getKey(cacheView);

    if (!CacheViewService.handlers[cacheViewString]) {
      CacheViewService.handlers[cacheViewString] = handler;
      return {
        existPreviously: false,
        handler: CacheViewService.handlers[cacheViewString]
      };
    }

    return {
      existPreviously: true,
      handler: CacheViewService.handlers[cacheViewString]
    };
  }

  /**
   * Clears all in-memory handlers, preloaded snapshots, and persisted entries in Ionic Storage.
   * Typically called on user logout or session reset.
   */
  public dispose(): void {
    CacheViewService.handlers = {};
    CacheViewService.preloadedData = {};
    CacheViewService.storageInstance?.clear();
  }
}
