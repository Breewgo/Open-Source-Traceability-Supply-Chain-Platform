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
