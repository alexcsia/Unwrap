import { pollQueue } from "@/lib/queue";

export async function startWorkers() {
  const { historyWorker } =
    await import("./historyIngestion/historyIngestion.worker");
  const { deleteUserWorker } = await import("./userDeletion/deleteUser.worker");
  const { pollerWorker } = await import("./platformPolling/poller.worker");
  const { musicBrainzWorker } =
    await import("./musicBrainzEnrichment/enrichment.worker");
  const { lastfmWorker } = await import("./lastfmEnrichment/enrichment.worker");
  const { maintenanceWorker, scheduleTrackSweep } =
    await import("./maintenance/maintenance.worker");

  await scheduleTrackSweep();

  console.log("[worker] all workers started");

  return async function stopWorkers() {
    await Promise.all([
      historyWorker.close(),
      deleteUserWorker.close(),
      pollerWorker.close(),
      musicBrainzWorker.close(),
      lastfmWorker.close(),
      maintenanceWorker.close(),
    ]);
  };
}
