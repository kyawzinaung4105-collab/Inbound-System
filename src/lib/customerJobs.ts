import { supabase } from '@/lib/supabase';

export type CustomerImportRow = {
  phone: string;
  customer_name: string;
  client_id: string;
  nrc_no: string;
  detail_address: string;
  village: string;
  branch_name: string;
};

export interface PendingImportRecovery {
  jobId: string;
  userId: string;
  fileName: string;
  rows: CustomerImportRow[];
  savedAt: string;
}

const databaseName = 'inbound-system-background-jobs';
const storeName = 'pending-imports';
const batchSize = 200;
const uploadsInProgress = new Map<string, Promise<number>>();

function openRecoveryDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('This browser does not support saved import recovery.'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(storeName)) {
        database.createObjectStore(storeName, { keyPath: 'jobId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open saved import recovery data.'));
    request.onblocked = () => reject(new Error('Saved import recovery is blocked by another browser tab.'));
  });
}

export async function savePendingImportRecovery(
  jobId: string,
  userId: string,
  fileName: string,
  rows: CustomerImportRow[],
): Promise<void> {
  const database = await openRecoveryDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite');
      transaction.objectStore(storeName).put({
        jobId,
        userId,
        fileName,
        rows,
        savedAt: new Date().toISOString(),
      } satisfies PendingImportRecovery);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save import recovery data.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Could not save import recovery data.'));
    });
  } finally {
    database.close();
  }
}

export async function getPendingImportRecovery(jobId: string): Promise<PendingImportRecovery | null> {
  const database = await openRecoveryDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(storeName, 'readonly').objectStore(storeName).get(jobId);
      request.onsuccess = () => resolve((request.result as PendingImportRecovery | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error('Could not read saved import recovery data.'));
    });
  } finally {
    database.close();
  }
}

export async function deletePendingImportRecovery(jobId: string): Promise<void> {
  const database = await openRecoveryDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite');
      transaction.objectStore(storeName).delete(jobId);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not remove saved import recovery data.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Could not remove saved import recovery data.'));
    });
  } finally {
    database.close();
  }
}

export function uploadStagedCustomerImport(
  jobId: string,
  rows: CustomerImportRow[],
  onProgress?: (stagedRows: number) => void,
): Promise<number> {
  const existing = uploadsInProgress.get(jobId);
  if (existing) return existing;

  const upload = (async () => {
    const { data: stagedCount, error: countError } = await supabase.rpc('update_customer_import_staging', {
      p_job_id: jobId,
    });
    if (countError) throw new Error(`Could not check saved import progress. ${countError.message}`);

    let currentCount = Number(stagedCount ?? 0);
    onProgress?.(currentCount);

    for (let start = currentCount; start < rows.length; start += batchSize) {
      const batch = rows.slice(start, start + batchSize).map((row, offset) => ({
        job_id: jobId,
        row_number: start + offset + 1,
        row_data: row,
      }));
      const { error: stageError } = await supabase
        .from('customer_import_job_rows')
        .upsert(batch, { onConflict: 'job_id,row_number', ignoreDuplicates: true });
      if (stageError) throw new Error(`Could not save import rows ${start + 1}-${start + batch.length}. ${stageError.message}`);

      const { data: nextCount, error: updateError } = await supabase.rpc('update_customer_import_staging', {
        p_job_id: jobId,
      });
      if (updateError) throw new Error(`Could not update saved import progress. ${updateError.message}`);
      currentCount = Number(nextCount ?? start + batch.length);
      onProgress?.(currentCount);
    }

    if (currentCount !== rows.length) {
      const { data: finalCount, error: finalError } = await supabase.rpc('update_customer_import_staging', {
        p_job_id: jobId,
      });
      if (finalError) throw new Error(`Could not finish saving import rows. ${finalError.message}`);
      currentCount = Number(finalCount ?? currentCount);
      onProgress?.(currentCount);
    }

    if (currentCount === rows.length) {
      await deletePendingImportRecovery(jobId);
    }
    return currentCount;
  })().finally(() => {
    uploadsInProgress.delete(jobId);
  });

  uploadsInProgress.set(jobId, upload);
  return upload;
}
