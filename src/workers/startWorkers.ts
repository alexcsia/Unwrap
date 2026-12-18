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
  console.log("[debug] poll workers:", (await pollQueue.getWorkers()).length);
  console.log("[debug] poll counts:", await pollQueue.getJobCounts());

  //debug
  const heartbeat = setInterval(async () => {
    try {
      console.log(
        "[heartbeat]",
        new Date().toISOString(),
        await pollQueue.getJobCounts(
          "waiting",
          "active",
          "delayed",
          "failed",
          "completed",
        ),
      );
    } catch (e) {
      console.error("[heartbeat] failed", e);
    }
  }, 60_000);

  return async function stopWorkers() {
    clearInterval(heartbeat);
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
