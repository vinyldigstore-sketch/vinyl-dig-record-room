export type RecordDetailCatalogEntry = Readonly<{
  catalogId: string;
  artist: string;
  album: string;
  year: string;
  rarity: string;
  description: string;
}>;

/**
 * Read-only display metadata copied from the connected GitHub catalog.
 * Runtime collection values still take precedence for the actual
 * jacket, artist, title, genre, year, and article URL.
 */
export const recordDetailCatalog: readonly RecordDetailCatalogEntry[] = [
  {
    catalogId: 'hiphop-001',
    artist: 'A Tribe Called Quest',
    album: 'The Low End Theory',
    year: '1991',
    rarity: 'COMMON',
    description: 'ジャズの質感とヒップホップのビートが交差する、90年代を代表するクラシック。',
  },
  {
    catalogId: 'soul-001',
    artist: 'Marvin Gaye',
    album: "What's Going On",
    year: '1971',
    rarity: 'LEGENDARY',
    description: 'ソウル・ミュージックの歴史に残るコンセプチュアルな名盤。',
  },
  {
    catalogId: 'funk-001',
    artist: 'Funkadelic',
    album: 'Maggot Brain',
    year: '1971',
    rarity: 'EPIC',
    description: 'Eddie Hazelのギターが深い情感を描き出す、Funkadelicを代表するサイケデリック・ファンクの名演。',
  },
  {
    catalogId: 'disco-001',
    artist: 'Chic',
    album: "C'est Chic",
    year: '1978',
    rarity: 'COMMON',
    description: 'Bernard EdwardsとNile Rodgersのグルーヴが光る、ディスコの洗練を刻んだChicの代表作。',
  },
  {
    catalogId: 'jazz-002',
    artist: 'Lee Morgan',
    album: 'The Sidewinder',
    year: '1964',
    rarity: 'EPIC',
    description: 'ブルーノートを代表するLee Morganの演奏と、ダンスフロアにも響くリズムが魅力のジャズ・クラシック。',
  },
  {
    catalogId: 'hiphop-002',
    artist: 'Eric B. & Rakim',
    album: 'Paid in Full',
    year: '1987',
    rarity: 'RARE',
    description: 'Rakimの緻密なライミングとEric B.のプロダクションが、ヒップホップの表現を更新した1987年の名盤。',
  },
  {
    catalogId: 'rnb-006',
    artist: 'Janet Jackson',
    album: 'The Velvet Rope',
    year: '1997',
    rarity: 'EPIC',
    description: '内面の揺らぎや人との距離を描き、90年代R&Bの表現を深めたJanet Jacksonの作品。',
  },
  {
    catalogId: 'neo-soul-001',
    artist: 'Jill Scott',
    album: 'Who Is Jill Scott? Words and Sounds Vol. 1',
    year: '2000',
    rarity: 'RARE',
    description: '詩的な言葉と豊かな歌声、生演奏の温度が溶け合うネオソウルの重要作。',
  },
  {
    catalogId: 'citypop-001',
    artist: 'ANRI',
    album: 'TIMELY!!',
    year: '1983',
    rarity: 'EPIC',
    description: '角松敏生のプロデュースによる、都会的なサウンドと夏の空気を封じ込めたシティポップの名盤。',
  },
  {
    catalogId: 'rock-001',
    artist: 'Talking Heads',
    album: 'Remain in Light',
    year: '1980',
    rarity: 'LEGENDARY',
    description: '反復するリズムとアフリカ音楽の影響を取り込み、ロックの構造を拡張した作品。',
  },
  {
    catalogId: 'jazz-003',
    artist: 'Miles Davis',
    album: 'In a Silent Way',
    year: '1969',
    rarity: 'LEGENDARY',
    description: 'エレクトリックな響きとテープ編集によって、ジャズの新しい時間感覚を切り開いた作品。',
  },
  {
    catalogId: 'funk-002',
    artist: 'Ohio Players',
    album: 'FIRE',
    year: '1974',
    rarity: 'RARE',
    description: '鋭いホーンと粘りのあるリズム隊が生み出す、Ohio Playersのファンク・クラシック。',
  },
  {
    catalogId: 'rnb-007',
    artist: 'Lauryn Hill',
    album: 'THE MISEDUCATION OF LAURYN HILL',
    year: '1998',
    rarity: 'COMMON',
    description: '歌とラップ、率直な言葉がひとつになった1998年のソロ・デビュー作。',
  },
  {
    catalogId: 'hiphop-008',
    artist: 'Eminem',
    album: 'THE MARSHALL MATHERS LP',
    year: '2000',
    rarity: 'COMMON',
    description: '言葉の表現力とストーリーテリングで時代を揺さぶった2000年作。',
  },
  {
    catalogId: 'soul-002',
    artist: 'Al Green',
    album: 'CALL ME',
    year: '1973',
    rarity: 'COMMON',
    description: 'Al Greenの歌声とHi Recordsの温かなアンサンブルが響く1973年作。',
  },
  {
    catalogId: 'funk-003',
    artist: 'Parliament',
    album: 'MOTHERSHIP CONNECTION',
    year: '1975',
    rarity: 'COMMON',
    description: 'George Clintonが築いたP-Funkの宇宙観を象徴する1975年の名盤。',
  },
  {
    catalogId: 'disco-002',
    artist: 'Sister Sledge',
    album: 'WE ARE FAMILY',
    year: '1979',
    rarity: 'COMMON',
    description: 'Nile RodgersとBernard Edwardsのプロダクションが光るディスコ・クラシック。',
  },
  {
    catalogId: 'rock-002',
    artist: 'Fleetwood Mac',
    album: 'RUMOURS',
    year: '1977',
    rarity: 'COMMON',
    description: '複数のソングライターの個性とバンドの演奏が結実した1977年作。',
  },
];

function normalizeRecordName(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function getRecordDetailMetadata(
  artist: string,
  album: string,
): RecordDetailCatalogEntry | null {
  const normalizedArtist = normalizeRecordName(artist);
  const normalizedAlbum = normalizeRecordName(album);
  const matches = recordDetailCatalog.filter((entry) =>
    normalizeRecordName(entry.artist) === normalizedArtist &&
    normalizeRecordName(entry.album) === normalizedAlbum,
  );
  return matches.length === 1 ? matches[0] : null;
}
