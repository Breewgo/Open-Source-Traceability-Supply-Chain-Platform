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

// to use:
// addTrace({
//      id: 'traceID',
//      productId: 'productID',
//      timestamp: new Date().toISOString()
//      + more if needed
//})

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
            r;esolve(key);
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