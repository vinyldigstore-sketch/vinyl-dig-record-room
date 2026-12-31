export type Album = {
  id: string;
  title: string;
  artist: string;
  year: string;
  side: string;
  color: string;
  accent: string;
  note: string;
  source?: 'demo' | 'collection';
  genre?: string | null;
  coverImageUrl?: string | null;
  articleUrl?: string | null;
  articleSlug?: string | null;
  collectionRecordKind?: 'shared' | 'personal';
  spotifyId?: string | null;
  spotifyType?: 'track' | 'album' | 'playlist' | null;
};

// Local seed records intentionally model the shape of a future shared catalog.
export const albums: Album[] = [
  { id: 'amber-window', title: '琥珀の窓辺', artist: '三枝 透', year: '1983', side: 'A / 04:18', color: '#b6945d', accent: '#45584d', note: '夕暮れの小さな組曲' },
  { id: 'still-life', title: '静物の午後', artist: '水野 玲子', year: '1987', side: 'A / 05:02', color: '#bd5f48', accent: '#e4b66c', note: 'ピアノと雨の記録' },
  { id: 'blue-hour', title: '青い時間', artist: '北川 航', year: '1979', side: 'B / 03:46', color: '#44636b', accent: '#c2a373', note: '海辺で録った断片' },
  { id: 'soft-current', title: 'やわらかな流れ', artist: '遠野 まどか', year: '1991', side: 'A / 04:31', color: '#966b83', accent: '#d4a68b', note: '夜更けのための音楽' },
];
