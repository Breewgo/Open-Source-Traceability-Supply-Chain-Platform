const DB_NAME = 'OfflineDatabase';
const DB_VERSION = 1;
const STORE_NAME = 'traces';
const KEY_NAME = 'id';

let dbPromise;

function DB() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
        const request = window.indexedDB.open(
            DB_NAME,
            DB_VERSION
        );

        request.onupgradeneeded = (event) => {
            const database = event.target.result;

            if (!database.objectStoreNames.contains(STORE_NAME)) {
                database.createObjectStore(STORE_NAME, { keyPath: KEY_NAME });
            }
        };

        request.onsuccess = (event) => {
            const database = event.target.result;

            database.onclose = () => {
                dbPromise = undefined;
            };

            resolve(database);
        };

        request.onerror = () => {
            dbPromise = undefined;
            reject(request.error);
        };
    });

    return dbPromise
}

// saves a trace to the database
export async function addTrace(trace) {
    const database = await DB();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(
            STORE_NAME,
            'readwrite'
        );

        const store = transaction.objectStore(STORE_NAME);
        const request = store.add(trace);

        let key;

        request.onsuccess = () => {
            key = request.result;
        };

        transaction.oncomplete = () => {
            resolve(key);
        }

        request.onerror = () => {
            reject(transaction.error ?? request.error);
        };

        transaction.onabort = () => {
            reject(
                transaction.error ??
                request.error ??
                new Error('Save aborted.')
            );
        };
    });
}

// Runs one request against the traces store and resolves when its transaction finishes.
async function withStore(mode, run) {
    const database = await DB();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, mode);
        const request = run(transaction.objectStore(STORE_NAME));
        let result;

        request.onsuccess = () => {
            result = request.result;
        };
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error ?? request.error);
        transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted.'));
    });
}

// every trace saved on this device
export function listTraces() {
    return withStore('readonly', (store) => store.getAll());
}

// one trace by id, or undefined
export function getTrace(id) {
    return withStore('readonly', (store) => store.get(id));
}

// replaces a saved trace (same id)
export function updateTrace(trace) {
    return withStore('readwrite', (store) => store.put(trace));
}

// deletes a trace once the server has it
export function removeTrace(id) {
    return withStore('readwrite', (store) => store.delete(id));
}

// deletes every trace (tests, or a device reset)
export function clearTraces() {
    return withStore('readwrite', (store) => store.clear());
}

// Read/check/change a record in one transaction, including ownership checks.
export async function changeTrace(id, change) {
    const database = await DB();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.get(id);
        let result;
        let failure;
        request.onsuccess = () => {
            try {
                result = change(request.result);
                if (result === null) store.delete(id);
                else if (result !== undefined) store.put(result);
            } catch (cause) {
                // Roll back the transaction and propagate a failed application check.
                failure = cause;
                transaction.abort();
            }
        };
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = (event) => reject(failure ?? transaction.error ?? event.target.error ?? new Error('Change failed.'));
        transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Change aborted.'));
    });
}

// A complete immutable batch replaces its editable draft atomically. A different
// window's newer draft must never be cleared by a delayed submission.
export async function commitTraceDraft(draftId, queued) {
    const database = await DB();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const existing = store.get(queued.id);
        const draft = store.get(draftId);
        let result = queued;
        let failure;
        draft.onsuccess = () => {
            if (existing.result) {
                const saved = existing.result;
                if (saved.kind !== queued.kind || saved.userId !== queued.userId || saved.companyId !== queued.companyId ||
                    JSON.stringify(saved.batch) !== JSON.stringify(queued.batch)) {
                    failure = new Error('This batch id was already queued with different inputs.');
                    transaction.abort();
                } else result = saved;
                return;
            }
            if (JSON.stringify(draft.result) !== JSON.stringify(queued.batch)) {
                failure = new Error('This draft changed in another window. Reload before submitting.');
                transaction.abort();
                return;
            }
            store.add(queued);
            store.delete(draftId);
        };
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = (event) => reject(failure ?? transaction.error ?? event.target.error ?? new Error('Submission failed.'));
        transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Submission aborted.'));
    });
}
