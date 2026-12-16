import type { Platform } from "@/models/connectedPlatforms/types";

export type ImportUploadJobData = { uploadId: string };

export type IngestEntry = {
  spotify_track_uri: string;
  platformName: Platform;
  master_metadata_track_name: string;
  master_metadata_album_album_name: string;
  ms_played: number; // duration played can be less than full song
  source: string;
  isrc?: string | null;
  metadata?: Record<string, unknown> | null;
  ts: string;
  uploadedAt?: string | null;
  master_metadata_album_artist_name: string;
};

export type IngestBatchJobData = {
  userId: string;
  platform: Platform;
  entries: IngestEntry[];
};

export type HistoryJobData = ImportUploadJobData | IngestBatchJobData;

export interface DeleteUserJobData {
  userId: string;
}
export interface UploadData {
  userId: string;
  platformTrackId: string;
  platformName: string;
  trackName: string;
  albumName: string;
  durationMs: number;
  source: string;
  isrc?: string;
  metadata: any;
  playedAt: Date;
  uploadedAt: Date;
  artists: UploadArtist[];
}

export interface UploadArtist {
  platformId: string;
  name: string;
}

export interface pollerData {
  userId: string;
  platform: Platform;
}
