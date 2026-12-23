export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startTeamsAutoSyncService } = await import('@/lib/teamsSyncService');
    startTeamsAutoSyncService(60000);
    const { startTeamsWatcherService } = await import('@/lib/teamsWatcherService');
    startTeamsWatcherService();
    const { startPpwQueueService } = await import('@/lib/ppwAutomationService');
    startPpwQueueService(30000);
    const { startCommunicationAutoSyncService } = await import('@/lib/communicationSyncService');
    startCommunicationAutoSyncService(15 * 60 * 1000);
  }
}
