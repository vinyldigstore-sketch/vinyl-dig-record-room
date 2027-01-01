import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ACESFilmicToneMapping,
  CatmullRomCurve3,
  CanvasTexture,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  RepeatWrapping,
  Shape,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
} from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, RoundedBox } from '@react-three/drei';
import type { Album } from '../data/albums';
import {
  FRONT_FACING_ALBUM_CAPACITY,
  getShelfPlacements,
  type ShelfPlacement,
} from '../lib/shelf-layout';

export type RecordRoomPhase =
  | 'choose'
  | 'selected'
  | 'taking-sleeve'
  | 'sleeve'
  | 'extracting-vinyl'
  | 'vinyl'
  | 'placing-vinyl'
  | 'platter'
  | 'playing'
  | 'paused';

export type RecordRoomTransition = 'taking-sleeve' | 'extracting-vinyl' | 'placing-vinyl';

const TRANSITION_DURATIONS: Record<RecordRoomTransition, number> = {
  'taking-sleeve': 0.72,
  'extracting-vinyl': 0.84,
  'placing-vinyl': 0.78,
};
const JACKET_HAND_POSITION: [number, number, number] = [-1.06, 1.1, 0.23];
const VINYL_EXTRACT_START: [number, number, number] = [-0.99, 1.14, 0.3];
const VINYL_EXTRACT_END: [number, number, number] = [-0.65, 1.18, 0.64];
const PLATTER_POSITION: [number, number, number] = [0.11, 0.93, 0.25];
const FULL_TURN = Math.PI * 2;
const VINYL_ROTATION_SPEED = FULL_TURN / 1.8;
const VINYL_SPIN_RAMP_SECONDS = 0.45;
const VINYL_SPIN_ACCELERATION = VINYL_ROTATION_SPEED / VINYL_SPIN_RAMP_SECONDS;
const ARM_REST_ANGLE = 0.58;
const ARM_OUTER_GROOVE_ANGLE = 0.38;
const ARM_INNER_GROOVE_ANGLE = 0.07;
const TONEARM_CURVE = new CatmullRomCurve3([
  new Vector3(0.02, 0.035, 0),
  new Vector3(-0.13, 0.034, 0),
  new Vector3(-0.28, 0.015, 0),
  new Vector3(-0.47, 0.008, 0),
  new Vector3(-0.7, 0.012, 0),
  new Vector3(-0.9, 0.016, 0),
  new Vector3(-1.04, 0.012, 0),
]);
function VinylDisc({ labelColor, title, artist }: { labelColor: string; title: string; artist: string }) {
  const labelTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const context = canvas.getContext('2d')!;
    const labelLightness = new Color(labelColor).getHSL({ h: 0, s: 0, l: 0 }).l;
    const inkColor = labelLightness > 0.55 ? '#30251d' : '#f5e8ca';
    context.fillStyle = labelColor;
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.strokeStyle = 'rgba(246, 230, 197, 0.88)';
    context.lineWidth = 7;
    context.beginPath();
    context.arc(256, 256, 222, 0, Math.PI * 2);
    context.stroke();
    context.strokeStyle = 'rgba(40, 29, 21, 0.74)';
    context.lineWidth = 5;
    context.beginPath();
    context.arc(256, 256, 194, 0, Math.PI * 2);
    context.stroke();

    context.fillStyle = inkColor;
    context.textAlign = 'center';
    context.font = '700 52px serif';
    context.fillText(title.toUpperCase().slice(0, 24), 256, 238, 380);
    context.fillStyle = inkColor;
    context.font = '600 36px sans-serif';
    context.fillText(artist.toUpperCase().slice(0, 26), 256, 276, 380);

    context.fillStyle = inkColor;
    context.fillRect(124, 159, 94, 10);
    context.fillStyle = inkColor;
    context.fillRect(299, 337, 88, 8);

    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }, [artist, labelColor, title]);

  return (
    <>
      <mesh castShadow>
        <cylinderGeometry args={[0.78, 0.78, 0.045, 128]} />
        <meshStandardMaterial color="#17191a" metalness={0.42} roughness={0.28} />
      </mesh>
      {Array.from({ length: 18 }, (_, i) => (
        <mesh key={i} position={[0, 0.024 + i * 0.00015, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.32 + i * 0.023, 0.002, 4, 128]} />
          <meshStandardMaterial color={i % 2 ? '#555453' : '#85817a'} metalness={0.72} roughness={0.2} transparent opacity={0.32} />
        </mesh>
      ))}
      {[0.48, 0.67].map((radius, index) => (
        <mesh key={`sheen-${index}`} position={[0, 0.025 + index * 0.0004, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[radius, 0.005, 6, 128, Math.PI * 0.58]} />
          <meshBasicMaterial color="#d4c9b0" transparent opacity={0.3} />
        </mesh>
      ))}
      <mesh position={[0, 0.027, 0]}>
        <cylinderGeometry args={[0.22, 0.22, 0.009, 64]} />
        <meshStandardMaterial color={labelColor} roughness={0.75} />
      </mesh>
      <mesh position={[0, 0.033, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.218, 64]} />
        <meshBasicMaterial map={labelTexture} toneMapped={false} side={DoubleSide} />
      </mesh>
      <mesh position={[0, 0.034, 0]}>
        <cylinderGeometry args={[0.024, 0.024, 0.012, 24]} />
        <meshStandardMaterial color="#dfd0ad" metalness={0.44} roughness={0.25} />
      </mesh>
    </>
  );
}

function JacketDisplayStand() {
  return (
    <group position={[-1.06, 0.43, 0.2]} scale={0.68}>
      {/* Walnut plinth with a soft inset to keep the sleeve visually grounded. */}
      <mesh position={[0, 0.1, -0.02]} castShadow receiveShadow>
        <boxGeometry args={[0.32, 0.16, 0.5]} />
        <meshStandardMaterial color="#38251c" roughness={0.58} />
      </mesh>
      <mesh position={[0, 0.185, -0.02]}>
        <boxGeometry args={[0.28, 0.018, 0.39]} />
        <meshStandardMaterial color="#59604c" roughness={0.94} />
      </mesh>

      {/* A padded back rest and slender brass rails frame the album cover. */}
      <mesh position={[0, 0.98, -0.14]} castShadow>
        <boxGeometry args={[0.68, 0.84, 0.055]} />
        <meshStandardMaterial color="#495347" roughness={0.92} />
      </mesh>
      {[-0.36, 0.36].map((x) => (
        <group key={`display-rail-${x}`}>
          <mesh position={[x, 0.98, 0.045]} castShadow>
            <boxGeometry args={[0.045, 0.9, 0.07]} />
            <meshStandardMaterial color="#68472d" roughness={0.52} />
          </mesh>
          <mesh position={[x, 0.98, 0.085]}>
            <boxGeometry args={[0.012, 0.82, 0.012]} />
            <meshStandardMaterial color="#c0a164" metalness={0.76} roughness={0.28} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 1.44, 0.045]}>
        <boxGeometry args={[0.76, 0.045, 0.07]} />
        <meshStandardMaterial color="#775638" roughness={0.48} />
      </mesh>
      <mesh position={[0, 0.63, 0.105]} castShadow>
        <boxGeometry args={[0.72, 0.075, 0.18]} />
        <meshStandardMaterial color="#b08a52" metalness={0.68} roughness={0.34} />
      </mesh>

      {/* Rear easel braces keep the display light rather than box-like. */}
      {[-0.075, 0.075].map((x) => (
        <mesh
          key={`display-brace-${x}`}
          position={[x, 0.54, -0.31]}
          rotation={[-0.34, 0, 0]}
          castShadow
        >
          <boxGeometry args={[0.055, 0.94, 0.055]} />
          <meshStandardMaterial color="#5a3d2a" roughness={0.6} />
        </mesh>
      ))}
      <mesh position={[0, 0.18, -0.3]}>
        <boxGeometry args={[0.58, 0.045, 0.055]} />
        <meshStandardMaterial color="#a17d4d" metalness={0.52} roughness={0.42} />
      </mesh>
    </group>
  );
}

type RoomProps = {
  albums: Album[];
  selectedId: string;
  phase: RecordRoomPhase;
  playing: boolean;
  turntableStopped: boolean;
  needleDown: boolean;
  playbackProgress: number;
  allowSelection?: boolean;
  selectableAlbumIds?: ReadonlySet<string>;
  allowNeedleInteraction?: boolean;
  onNeedleToggle: () => void;
  onSelect: (id: string) => void;
  onTransitionComplete: (phase: RecordRoomTransition) => void;
};

function Jacket({ album, position, active, onClick, scale = 1, rotation = [0, 0, 0] }: {
  album: Album;
  position: [number, number, number];
  active?: boolean;
  onClick?: () => void;
  scale?: number;
  rotation?: [number, number, number];
}) {
  const [coverTexture, setCoverTexture] = useState<Texture | null>(null);
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = album.color;
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = album.accent;
    ctx.beginPath();
    ctx.arc(256, 252, 136, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(242,220,178,.62)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(256, 252, 94, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(243,226,195,.86)';
    ctx.font = '500 34px serif';
    ctx.textAlign = 'center';
    ctx.fillText(album.title, 256, 442);
    ctx.fillStyle = 'rgba(243,226,195,.6)';
    ctx.font = '22px sans-serif';
    ctx.fillText(album.artist, 256, 477);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return map;
  }, [album]);

  useEffect(() => {
    setCoverTexture(null);
    if (!album.coverImageUrl) return;

    let activeLoad = true;
    const loader = new TextureLoader();
    loader.setCrossOrigin('anonymous');
    const loadedTexture = loader.load(
      album.coverImageUrl,
      (loaded) => {
        if (!activeLoad) {
          loaded.dispose();
          return;
        }
        loaded.colorSpace = SRGBColorSpace;
        loaded.needsUpdate = true;
        setCoverTexture(loaded);
      },
      undefined,
      () => {
        if (activeLoad) setCoverTexture(null);
      },
    );

    return () => {
      activeLoad = false;
      loadedTexture.dispose();
    };
  }, [album.coverImageUrl]);

  return (
    <group position={position} rotation={rotation} scale={scale} onClick={onClick}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[0.72, 0.78, 0.075]} />
        <meshStandardMaterial color="#33271e" roughness={0.88} />
      </mesh>
      <mesh position={[0, 0, 0.041]}>
        <planeGeometry args={[0.69, 0.75]} />
        <meshStandardMaterial map={coverTexture ?? texture} roughness={0.82} />
      </mesh>
      {active && <mesh position={[0, 0, 0.047]}>
        <planeGeometry args={[0.72, 0.78]} />
        <meshBasicMaterial color="#e2c486" wireframe transparent opacity={0.55} />
      </mesh>}
      {onClick && <mesh position={[0, 0, 0.06]}>
        <planeGeometry args={[0.72, 0.78]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>}
    </group>
  );
}

function SideRecordRacks({ albums }: { albums: Album[] }) {
  const decorativeCopies = albums.slice(0, Math.min(albums.length, 12));
  const sideCollections = [
    decorativeCopies.slice(0, Math.ceil(decorativeCopies.length / 2)),
    decorativeCopies.slice(Math.ceil(decorativeCopies.length / 2)),
  ];
  const tierYs = [0.08, 1, 1.92, 2.84, 3.76];
  const rackZ = 0.45;

  return (
    <>
      {([-1, 1] as const).map((side, sideIndex) => {
        const collection = sideCollections[sideIndex];
        const tiers: Album[][] = [[], [], [], []];
        collection.forEach((album, index) => {
          const tierIndex = Math.min(3, Math.floor((index * 4) / collection.length));
          tiers[tierIndex].push(album);
        });

        return (
          <group key={`side-record-rack-${side}`} position={[side * 4.7, 0, rackZ]}>
            {/* Shelves are counted from the bottom; tier index 0 stays empty. */}
            {tierYs.map((y, tierIndex) => (
              <group key={`side-tier-${tierIndex}`}>
                <mesh position={[0, y, 0]} castShadow receiveShadow>
                  <boxGeometry args={[0.48, 0.1, 4.08]} />
                  <meshStandardMaterial color="#69442a" roughness={0.62} />
                </mesh>
                {tierIndex < 4 && (
                  <>
                    <mesh position={[-side * 0.18, y + 0.84, 0]}>
                      <boxGeometry args={[0.055, 0.035, 3.9]} />
                      <meshStandardMaterial color="#765632" metalness={0.72} roughness={0.34} />
                    </mesh>
                    <mesh position={[-side * 0.18, y + 0.816, 0]}>
                      <boxGeometry args={[0.024, 0.012, 3.72]} />
                      <meshStandardMaterial
                        color="#f0d19a"
                        emissive="#d99f56"
                        emissiveIntensity={0.3}
                        roughness={0.46}
                      />
                    </mesh>
                    <pointLight
                      position={[-side * 0.27, y + 0.78, 0]}
                      intensity={1.5}
                      distance={2.8}
                      decay={2}
                      color="#f5c982"
                    />
                  </>
                )}
              </group>
            ))}
            {[-1, 1].map((postSide) => (
              <mesh
                key={`side-rack-post-${postSide}`}
                position={[-side * 0.12, 1.92, postSide * 2.02]}
                castShadow
              >
                <boxGeometry args={[0.28, 3.8, 0.09]} />
                <meshStandardMaterial color="#523522" roughness={0.68} />
              </mesh>
            ))}
            {tiers.map((tierAlbums, tierIndex) => {
              const count = tierAlbums.length;
              return tierAlbums.map((album, albumIndex) => {
                const z = count === 3
                  ? (albumIndex - 1) * 0.88
                  : (albumIndex - (count - 1) / 2) * 0.96;
                return (
                  <Jacket
                    key={`side-copy-${side}-${album.id}`}
                    album={album}
                    position={[-side * 0.27, tierYs[tierIndex + 1] + 0.46, z]}
                    scale={0.76}
                    rotation={[0, -side * Math.PI / 4, 0]}
                  />
                );
              });
            })}
          </group>
        );
      })}
    </>
  );
}

function ShelfSpine({ album, position, width, active, onClick }: {
  album: Album;
  position: [number, number, number];
  width: number;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <group position={position} onClick={onClick}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[width, 0.42, 0.14]} />
        <meshStandardMaterial color={album.color} roughness={0.86} />
      </mesh>
      <mesh position={[0, 0, 0.071]}>
        <boxGeometry args={[width * 0.58, 0.34, 0.006]} />
        <meshStandardMaterial color={album.accent} roughness={0.76} />
      </mesh>
      {active && (
        <mesh position={[0, 0, 0.076]}>
          <boxGeometry args={[width + 0.004, 0.424, 0.006]} />
          <meshBasicMaterial color="#e2c486" wireframe transparent opacity={0.72} />
        </mesh>
      )}
      {onClick && (
        <mesh position={[0, 0, 0.08]}>
          <boxGeometry args={[width + 0.008, 0.44, 0.01]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

function ShelfCubby({ placement }: { placement: ShelfPlacement }) {
  if (placement.kind !== 'cover') return null;
  const coverWidth = 0.72 * placement.scale;
  const coverHeight = 0.78 * placement.scale;
  const frameWidth = placement.halfWidth * 2;
  const frameHeight = 1.16 * placement.scale;
  const rail = 0.045;
  const depth = 0.075;
  const railZ = -1.65;
  const halfWidth = frameWidth / 2;
  const halfHeight = frameHeight / 2;
  const sideX = halfWidth - rail / 2;
  const edgeY = halfHeight - rail / 2;
  const coverHalfWidth = coverWidth / 2;
  const coverHalfHeight = coverHeight / 2;

  return (
    <group position={[placement.position[0], placement.position[1], 0]}>
      <mesh position={[0, 0, -1.735]} receiveShadow>
        <boxGeometry args={[frameWidth, frameHeight, 0.09]} />
        <meshStandardMaterial color="#302117" roughness={0.94} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={`cubby-side-${side}`} position={[side * sideX, 0, railZ]} castShadow>
          <boxGeometry args={[rail, frameHeight, depth]} />
          <meshStandardMaterial color="#765335" roughness={0.62} />
        </mesh>
      ))}
      {[-1, 1].map((edge) => (
        <mesh key={`cubby-edge-${edge}`} position={[0, edge * edgeY, railZ]} castShadow>
          <boxGeometry args={[frameWidth, rail, depth]} />
          <meshStandardMaterial color="#765335" roughness={0.62} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh
          key={`cubby-liner-${side}`}
          position={[side * (coverHalfWidth + 0.018), 0, railZ + 0.038]}
        >
          <boxGeometry args={[0.012, coverHeight + 0.04, 0.009]} />
          <meshStandardMaterial color="#a28250" metalness={0.46} roughness={0.44} />
        </mesh>
      ))}
      {[-1, 1].map((edge) => (
        <mesh
          key={`cubby-liner-edge-${edge}`}
          position={[0, edge * (coverHalfHeight + 0.018), railZ + 0.038]}
        >
          <boxGeometry args={[coverWidth + 0.04, 0.012, 0.009]} />
          <meshStandardMaterial color="#a28250" metalness={0.46} roughness={0.44} />
        </mesh>
      ))}
    </group>
  );
}

function TurntableBrandMark() {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const context = canvas.getContext('2d')!;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#d3ba88';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = '600 52px Georgia, serif';
    context.fillText('VINYL DIG', 256, 65);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return map;
  }, []);

  return (
    <group>
      <mesh position={[0, -0.015, 1.137]}>
        <boxGeometry args={[0.88, 0.19, 0.018]} />
        <meshStandardMaterial color="#705537" metalness={0.64} roughness={0.38} />
      </mesh>
      <mesh position={[0, -0.015, 1.148]}>
        <boxGeometry args={[0.84, 0.15, 0.008]} />
        <meshStandardMaterial color="#202426" metalness={0.22} roughness={0.52} />
      </mesh>
      <mesh position={[0, -0.015, 1.153]}>
        <planeGeometry args={[0.77, 0.115]} />
        <meshBasicMaterial map={texture} transparent toneMapped={false} />
      </mesh>
    </group>
  );
}

function RoomScene({
  albums,
  selectedId,
  phase,
  playing,
  turntableStopped,
  needleDown,
  playbackProgress,
  allowSelection = true,
  selectableAlbumIds,
  allowNeedleInteraction = false,
  onNeedleToggle,
  onSelect,
  onTransitionComplete,
}: RoomProps) {
  const viewportWidth = useThree((state) => state.size.width);
  const camera = useThree((state) => state.camera);
  const loungeFabricTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) return null;

    // Fine, stepped houndstooth repeat rather than a large checkerboard.
    const tile = 16;
    for (let row = 0; row < 8; row += 1) {
      for (let column = 0; column < 8; column += 1) {
        const x = column * tile;
        const y = row * tile;
        context.fillStyle = (row + column) % 2 === 0 ? '#285b84' : '#173f65';
        context.fillRect(x, y, tile, tile);
        context.fillStyle = (row + column) % 2 === 0 ? '#aec4c9' : '#7399aa';
        context.beginPath();
        if ((row + column) % 2 === 0) {
          context.moveTo(x + 2, y + 2);
          context.lineTo(x + 8, y + 2);
          context.lineTo(x + 8, y + 5);
          context.lineTo(x + 13, y + 5);
          context.lineTo(x + 13, y + 8);
          context.lineTo(x + 10, y + 8);
          context.lineTo(x + 10, y + 14);
          context.lineTo(x + 7, y + 14);
          context.lineTo(x + 7, y + 10);
          context.lineTo(x + 4, y + 10);
          context.lineTo(x + 4, y + 7);
          context.lineTo(x + 2, y + 7);
        } else {
          context.moveTo(x + 14, y + 14);
          context.lineTo(x + 8, y + 14);
          context.lineTo(x + 8, y + 11);
          context.lineTo(x + 3, y + 11);
          context.lineTo(x + 3, y + 8);
          context.lineTo(x + 6, y + 8);
          context.lineTo(x + 6, y + 2);
          context.lineTo(x + 9, y + 2);
          context.lineTo(x + 9, y + 6);
          context.lineTo(x + 12, y + 6);
          context.lineTo(x + 12, y + 9);
          context.lineTo(x + 14, y + 9);
        }
        context.closePath();
        context.fill();
      }
    }
    // Fine crossed yarns soften the graphic check into a woven upholstery.
    context.strokeStyle = 'rgba(210, 231, 235, 0.13)';
    context.lineWidth = 0.7;
    for (let line = 1; line < 128; line += 4) {
      context.beginPath();
      context.moveTo(line, 0);
      context.lineTo(line, 128);
      context.moveTo(0, line);
      context.lineTo(128, line);
      context.stroke();
    }
    context.strokeStyle = 'rgba(5, 27, 43, 0.16)';
    context.lineWidth = 0.65;
    for (let line = 3; line < 128; line += 4) {
      context.beginPath();
      context.moveTo(line, 0);
      context.lineTo(line, 128);
      context.moveTo(0, line);
      context.lineTo(128, line);
      context.stroke();
    }

    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    return texture;
  }, []);
  const newYearHologramTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 320;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.shadowColor = '#58eaff';
    context.shadowBlur = 34;
    context.fillStyle = 'rgba(177, 249, 255, 0.98)';
    context.font = '600 112px Georgia, serif';
    context.fillText('HAPPY NEW YEAR', 512, 112);
    context.shadowBlur = 42;
    context.fillStyle = '#f5dfaa';
    context.font = '500 124px Georgia, serif';
    context.fillText('2027', 512, 242);
    context.shadowBlur = 0;
    context.strokeStyle = 'rgba(111, 229, 255, 0.7)';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(175, 178);
    context.lineTo(849, 178);
    context.stroke();
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }, []);
  const loungeWalnutTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) return null;
    const ground = context.createLinearGradient(0, 0, 0, 128);
    ground.addColorStop(0, '#75482b');
    ground.addColorStop(0.32, '#60391f');
    ground.addColorStop(0.68, '#74472a');
    ground.addColorStop(1, '#4b2b1b');
    context.fillStyle = ground;
    context.fillRect(0, 0, 256, 128);
    for (let line = 0; line < 32; line += 1) {
      const y = line * 4 + (line % 3);
      context.beginPath();
      context.moveTo(0, y);
      for (let x = 0; x <= 256; x += 32) {
        context.quadraticCurveTo(x + 16, y + Math.sin((x / 38) + line * 0.7) * 2.2, x + 32, y);
      }
      context.strokeStyle = line % 4 === 0
        ? 'rgba(205, 151, 99, 0.23)'
        : 'rgba(34, 18, 11, 0.14)';
      context.lineWidth = line % 4 === 0 ? 1.4 : 0.8;
      context.stroke();
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    return texture;
  }, []);
  const loungeShellGeometry = useMemo(() => {
    // Side profile of a continuous molded plywood bowl: a shallow seat that
    // sweeps upward into the characteristic long, reclined shoulder.
    const profile = new Shape();
    profile.moveTo(-0.66, 0.78);
    profile.bezierCurveTo(-0.67, 0.88, -0.59, 0.94, -0.48, 0.96);
    profile.bezierCurveTo(-0.22, 0.98, 0.02, 0.94, 0.23, 0.99);
    profile.bezierCurveTo(0.44, 1.04, 0.59, 1.29, 0.67, 1.56);
    profile.quadraticCurveTo(0.70, 1.68, 0.77, 1.69);
    profile.quadraticCurveTo(0.85, 1.69, 0.84, 1.59);
    profile.bezierCurveTo(0.81, 1.23, 0.63, 0.95, 0.38, 0.82);
    profile.quadraticCurveTo(0.18, 0.72, 0, 0.68);
    profile.bezierCurveTo(-0.21, 0.70, -0.44, 0.72, -0.56, 0.71);
    profile.quadraticCurveTo(-0.65, 0.70, -0.66, 0.78);
    profile.closePath();

    const geometry = new ExtrudeGeometry(profile, {
      depth: 1.12,
      bevelEnabled: true,
      bevelSegments: 4,
      bevelSize: 0.045,
      bevelThickness: 0.035,
      curveSegments: 16,
    });
    // Shape x is local z after rotation; extrusion becomes the broad x axis.
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(0.56, 0, 0);
    return geometry;
  }, []);
  useEffect(() => {
    const perspectiveCamera = camera as PerspectiveCamera;
    const mobile = viewportWidth < 640;
    perspectiveCamera.position.set(0, 2.4, mobile ? 14 : 8.7);
    perspectiveCamera.fov = mobile ? 62 : 42;
    perspectiveCamera.updateProjectionMatrix();
  }, [camera, viewportWidth]);
  const selected = albums.find((album) => album.id === selectedId) ?? albums[0];
  const selectedAlbumIndex = Math.max(0, albums.findIndex((album) => album.id === selectedId));
  const shelfPageStart = Math.floor(selectedAlbumIndex / FRONT_FACING_ALBUM_CAPACITY) *
    FRONT_FACING_ALBUM_CAPACITY;
  const shelfPageAlbums = albums.slice(
    shelfPageStart,
    shelfPageStart + FRONT_FACING_ALBUM_CAPACITY,
  );
  const shelfPlacements = useMemo(
    () => getShelfPlacements(shelfPageAlbums.length, viewportWidth),
    [shelfPageAlbums.length, viewportWidth],
  );
  const recordDiscRef = useRef<Group>(null);
  const armRef = useRef<Group>(null);
  const stylusRef = useRef<Mesh>(null);
  const strobeRef = useRef<MeshStandardMaterial>(null);
  const jacketRef = useRef<Group>(null);
  const handRecordRef = useRef<Group>(null);
  const spinSpeedRef = useRef(0);
  const spinAngleRef = useRef(0);
  const transitionElapsed = useRef(0);
  const transitionCompleted = useRef(false);
  const selectedShelfIndex = Math.max(
    0,
    shelfPageAlbums.findIndex((album) => album.id === selectedId),
  );
  const selectedShelfPlacement = shelfPlacements[selectedShelfIndex];
  const selectedShelfPosition = selectedShelfPlacement?.position ?? [0, 2.12, -1.61];
  const selectedShelfScale = selectedShelfPlacement?.kind === 'spine'
    ? 1
    : selectedShelfPlacement?.scale ?? (viewportWidth < 640 ? 0.62 : 0.76);
  const isRecordOnPlatter =
    (phase === 'platter' || phase === 'playing' || phase === 'paused') &&
    !turntableStopped;
  const armIsTracking = needleDown;
  const canChoose = allowSelection && (phase === 'choose' || phase === 'selected');
  const canChooseAlbum = (albumId: string) =>
    canChoose && (!selectableAlbumIds || selectableAlbumIds.has(albumId));
  const jacketIsInHand = phase !== 'choose' && phase !== 'selected';
  const handRecordIsVisible = phase === 'extracting-vinyl' || phase === 'vinyl' || phase === 'placing-vinyl';

  useEffect(() => {
    transitionElapsed.current = 0;
    transitionCompleted.current = false;
  }, [phase]);

  useFrame((state, delta) => {
    const targetSpinSpeed = isRecordOnPlatter ? VINYL_ROTATION_SPEED : 0;
    const currentSpinSpeed = spinSpeedRef.current;
    const speedDifference = targetSpinSpeed - currentSpinSpeed;
    const accelerationTime = Math.min(delta, Math.abs(speedDifference) / VINYL_SPIN_ACCELERATION);
    const speedAtAccelerationEnd = currentSpinSpeed
      + Math.sign(speedDifference) * VINYL_SPIN_ACCELERATION * accelerationTime;
    const steadyTime = Math.max(0, delta - accelerationTime);
    const rotationDelta = ((currentSpinSpeed + speedAtAccelerationEnd) / 2) * accelerationTime
      + targetSpinSpeed * steadyTime;
    spinSpeedRef.current = accelerationTime < delta ? targetSpinSpeed : speedAtAccelerationEnd;
    spinAngleRef.current = MathUtils.euclideanModulo(
      spinAngleRef.current - rotationDelta,
      FULL_TURN,
    );
    if (recordDiscRef.current) recordDiscRef.current.rotation.y = spinAngleRef.current;

    if (armRef.current) {
      const easedProgress = MathUtils.smoothstep(playbackProgress, 0, 1);
      const trackingAngle = MathUtils.lerp(ARM_OUTER_GROOVE_ANGLE, ARM_INNER_GROOVE_ANGLE, easedProgress);
      const target = armIsTracking ? trackingAngle : ARM_REST_ANGLE;
      armRef.current.rotation.y = MathUtils.damp(armRef.current.rotation.y, target, 2.7, delta);
    }
    if (stylusRef.current) {
      const target = needleDown ? -0.038 : -0.005;
      stylusRef.current.position.y = MathUtils.damp(stylusRef.current.position.y, target, 5, delta);
    }
    if (strobeRef.current) {
      const shimmer = playing ? (Math.sin(state.clock.elapsedTime * Math.PI * 12) + 1) * 0.06 : 0;
      strobeRef.current.emissiveIntensity = playing ? 0.34 + shimmer : 0.1;
    }

    if (phase === 'taking-sleeve' || phase === 'extracting-vinyl' || phase === 'placing-vinyl') {
      const duration = TRANSITION_DURATIONS[phase];
      transitionElapsed.current += Math.min(delta, 0.05);
      const progress = Math.min(transitionElapsed.current / duration, 1);
      const eased = MathUtils.smoothstep(progress, 0, 1);

      if (phase === 'taking-sleeve' && jacketRef.current) {
        jacketRef.current.position.set(
          MathUtils.lerp(selectedShelfPosition[0], JACKET_HAND_POSITION[0], eased),
          MathUtils.lerp(selectedShelfPosition[1], JACKET_HAND_POSITION[1], eased),
          MathUtils.lerp(selectedShelfPosition[2], JACKET_HAND_POSITION[2], eased),
        );
        jacketRef.current.scale.setScalar(MathUtils.lerp(selectedShelfScale, 0.78, eased));
        jacketRef.current.rotation.y = MathUtils.lerp(0, 0.06, eased);
      }

      if (phase === 'extracting-vinyl' && handRecordRef.current) {
        handRecordRef.current.position.set(
          MathUtils.lerp(VINYL_EXTRACT_START[0], VINYL_EXTRACT_END[0], eased),
          MathUtils.lerp(VINYL_EXTRACT_START[1], VINYL_EXTRACT_END[1], eased),
          MathUtils.lerp(VINYL_EXTRACT_START[2], VINYL_EXTRACT_END[2], eased),
        );
        handRecordRef.current.rotation.x = MathUtils.lerp(Math.PI / 2, 0, eased);
      }

      if (phase === 'placing-vinyl' && handRecordRef.current) {
        handRecordRef.current.position.set(
          MathUtils.lerp(VINYL_EXTRACT_END[0], PLATTER_POSITION[0], eased),
          MathUtils.lerp(VINYL_EXTRACT_END[1], PLATTER_POSITION[1], eased),
          MathUtils.lerp(VINYL_EXTRACT_END[2], PLATTER_POSITION[2], eased),
        );
        handRecordRef.current.scale.setScalar(MathUtils.lerp(0.44, 1, eased));
      }

      if (progress >= 1 && !transitionCompleted.current) {
        transitionCompleted.current = true;
        onTransitionComplete(phase);
      }
    }
  });

  return (
    <>
      <color attach="background" args={['#211811']} />
      <fog attach="fog" args={['#211811', 8, 17]} />
      <ambientLight intensity={0.62} color="#d4b98d" />
      <hemisphereLight intensity={0.42} color="#ddcaa8" groundColor="#251711" />
      <spotLight position={[-3.8, 5.2, 1.4]} angle={0.58} penumbra={0.8} intensity={72} color="#e8bd79" castShadow />
      <pointLight position={[3.4, 2.7, -1.4]} intensity={19} color="#c9764a" />
      <pointLight position={[-3.4, 1.8, -1.8]} intensity={13} color="#d9a861" />
      {/* New Year hologram: a transparent emissive canvas plane, fixed to the lounge feature wall. */}
      {newYearHologramTexture && (
        <group position={[0, 3.05, -2.39]}>
          <mesh>
            <planeGeometry args={[4.7, 1.47]} />
            <meshBasicMaterial map={newYearHologramTexture} transparent opacity={0.92} depthWrite={false} toneMapped={false} />
          </mesh>
          <pointLight position={[0, -0.12, 0.42]} color="#64dcff" intensity={1.8} distance={4.5} />
        </group>
      )}

      <mesh position={[0, 2.15, -2.55]} receiveShadow>
        <boxGeometry args={[9.4, 5.4, 0.2]} />
        <meshStandardMaterial color="#39251a" roughness={0.89} />
      </mesh>
      <mesh position={[0, -0.12, 0]} receiveShadow>
        <boxGeometry args={[10, 0.24, 7]} />
        <meshStandardMaterial color="#241811" roughness={0.72} />
      </mesh>
      {/* Quiet plank seams and raised walnut battens give the shell real material depth. */}
      {[-2.7, -1.8, -0.9, 0, 0.9, 1.8, 2.7].map((z) => (
        <mesh key={`floor-seam-${z}`} position={[0, 0.004, z]}>
          <boxGeometry args={[9.85, 0.008, 0.012]} />
          <meshStandardMaterial color="#302018" roughness={0.9} />
        </mesh>
      ))}
      {Array.from({ length: 11 }, (_, index) => (
        <mesh key={`wall-batten-${index}`} position={[-4.5 + index * 0.9, 2.15, -2.435]}>
          <boxGeometry args={[0.026, 5.15, 0.025]} />
          <meshStandardMaterial color={index % 2 ? '#39251a' : '#432a1c'} roughness={0.76} />
        </mesh>
      ))}
      {/* Matching walnut side walls extend the room shell toward the open front. */}
      {[-1, 1].map((side) => (
        <mesh
          key={`side-wall-${side}`}
          position={[side * 4.8, 2.15, 0.45]}
          receiveShadow
        >
          <boxGeometry args={[0.2, 5.4, 6]} />
          <meshStandardMaterial color="#39251a" roughness={0.89} />
        </mesh>
      ))}
      {[-1, 1].flatMap((side) =>
        Array.from({ length: 7 }, (_, index) => (
          <mesh
            key={`side-wall-batten-${side}-${index}`}
            position={[side * 4.687, 2.15, -2.25 + index * 0.9]}
            castShadow
          >
            <boxGeometry args={[0.026, 5.15, 0.025]} />
            <meshStandardMaterial color={index % 2 ? '#39251a' : '#432a1c'} roughness={0.76} />
          </mesh>
        )),
      )}
      {/* Inward-facing brass sconces carry the feature wall's warm light along both sides. */}
      {[-1, 1].map((side) => (
        <group
          key={`side-sconce-${side}`}
          position={[side * 4.67, 3.48, 0.55]}
          rotation={[0, side * -Math.PI / 2, 0]}
        >
          <mesh>
            <boxGeometry args={[0.18, 0.32, 0.055]} />
            <meshStandardMaterial color="#967346" metalness={0.78} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.015, 0.044]}>
            <boxGeometry args={[0.11, 0.22, 0.025]} />
            <meshStandardMaterial color="#e5c383" emissive="#c18e4a" emissiveIntensity={0.42} roughness={0.38} />
          </mesh>
          <pointLight position={[0, -0.02, 0.23]} intensity={4.5} distance={3.2} color="#d7a866" />
        </group>
      ))}
      {/* Soft brass wall sconces, fixed architectural lighting only. */}
      {[-4.48, 4.48].map((x) => (
        <group key={`sconce-${x}`} position={[x, 3.48, -2.31]}>
          <mesh>
            <boxGeometry args={[0.18, 0.32, 0.055]} />
            <meshStandardMaterial color="#967346" metalness={0.78} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.015, 0.044]}>
            <boxGeometry args={[0.11, 0.22, 0.025]} />
            <meshStandardMaterial color="#e5c383" emissive="#c18e4a" emissiveIntensity={0.42} roughness={0.38} />
          </mesh>
          <pointLight position={[0, -0.02, 0.23]} intensity={4.5} distance={3.2} color="#d7a866" />
        </group>
      ))}
      {/* A restrained woven runner on the open floor; it stays clear of the deck controls. */}
      <group position={[0, 0.012, 2.12]}>
        <mesh receiveShadow>
          <boxGeometry args={[4.65, 0.018, 1.48]} />
          <meshStandardMaterial color="#3b2923" roughness={0.98} />
        </mesh>
        <mesh position={[0, 0.011, 0]}>
          <boxGeometry args={[4.48, 0.006, 1.31]} />
          <meshStandardMaterial color="#49322c" roughness={1} />
        </mesh>
        {[-2.22, 2.22].map((x) => (
          <mesh key={`rug-border-${x}`} position={[x, 0.015, 0]}>
            <boxGeometry args={[0.018, 0.006, 1.31]} />
            <meshStandardMaterial color="#9a7950" metalness={0.08} roughness={0.9} />
          </mesh>
        ))}
      </group>
      {/* Broad, reclined plywood lounge chair and matching compact ottoman. */}
      <group position={[1.8, 0, 2.4]} rotation={[0, Math.PI / 2, 0]}>
        <mesh geometry={loungeShellGeometry} castShadow receiveShadow>
          <meshStandardMaterial
            map={loungeWalnutTexture}
            color="#d6b08a"
            roughness={0.34}
            metalness={0.02}
          />
        </mesh>
        {/* Rolled walnut perimeter gives the shell a visible wraparound cradle. */}
        {[-1, 1].map((side) => (
          <group key={`lounge-shell-edge-${side}`}>
            <mesh castShadow>
              <tubeGeometry
                args={[
                  new CatmullRomCurve3([
                    new Vector3(side * 0.505, 0.77, -0.61),
                    new Vector3(side * 0.505, 0.89, -0.49),
                    new Vector3(side * 0.505, 0.91, -0.20),
                    new Vector3(side * 0.505, 0.98, 0.10),
                    new Vector3(side * 0.505, 1.18, 0.35),
                    new Vector3(side * 0.505, 1.51, 0.57),
                    new Vector3(side * 0.505, 1.63, 0.64),
                  ]),
                  28,
                  0.042,
                  8,
                  false,
                ]}
              />
              <meshStandardMaterial map={loungeWalnutTexture} color="#c99b70" roughness={0.3} />
            </mesh>
            {/* Low arm caps, set at the shell edge rather than office-chair height. */}
            <RoundedBox
              args={[0.15, 0.12, 0.48]}
              radius={0.055}
              smoothness={4}
              position={[side * 0.48, 0.91, -0.18]}
              rotation={[0, 0, side * -0.025]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial map={loungeWalnutTexture} color="#d0a477" roughness={0.32} />
            </RoundedBox>
          </group>
        ))}
        {/* Seat, broad lumbar/back cushion, and separately upholstered headrest. */}
        <RoundedBox
          args={[0.92, 0.19, 0.66]}
          radius={0.095}
          smoothness={5}
          position={[0, 0.82, -0.30]}
          rotation={[-0.035, 0, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial map={loungeFabricTexture} color="#ffffff" roughness={0.94} />
        </RoundedBox>
        <RoundedBox
          args={[0.88, 0.65, 0.17]}
          radius={0.09}
          smoothness={5}
          position={[0, 1.22, 0.24]}
          rotation={[0.68, 0, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial map={loungeFabricTexture} color="#ffffff" roughness={0.94} />
        </RoundedBox>
        <RoundedBox
          args={[0.81, 0.34, 0.17]}
          radius={0.09}
          smoothness={5}
          position={[0, 1.63, 0.57]}
          rotation={[0.68, 0, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial map={loungeFabricTexture} color="#ffffff" roughness={0.94} />
        </RoundedBox>

        {/* Short chrome neck and restrained five-star base. */}
        <mesh position={[0, 0.47, 0.02]} castShadow>
          <cylinderGeometry args={[0.085, 0.10, 0.28, 20]} />
          <meshStandardMaterial color="#c5cbca" metalness={0.88} roughness={0.2} />
        </mesh>
        <mesh position={[0, 0.285, 0.02]} castShadow>
          <cylinderGeometry args={[0.14, 0.15, 0.07, 20]} />
          <meshStandardMaterial color="#252a2b" metalness={0.65} roughness={0.28} />
        </mesh>
        {Array.from({ length: 5 }, (_, index) => {
          const angle = (index / 5) * Math.PI * 2;
          const endX = Math.cos(angle) * 0.40;
          const endZ = Math.sin(angle) * 0.40 + 0.02;
          return (
            <group key={`chair-star-spoke-${index}`}>
              <mesh castShadow>
                <tubeGeometry
                  args={[
                    new CatmullRomCurve3([
                      new Vector3(0, 0.285, 0.02),
                      new Vector3(Math.cos(angle) * 0.22, 0.20, Math.sin(angle) * 0.22 + 0.02),
                      new Vector3(endX, 0.12, endZ),
                    ]),
                    10,
                    0.022,
                    8,
                    false,
                  ]}
                />
                <meshStandardMaterial color="#c8cfce" metalness={0.91} roughness={0.17} />
              </mesh>
              <mesh position={[endX, 0.105, endZ]} scale={[0.055, 0.035, 0.055]} castShadow>
                <sphereGeometry args={[1, 12, 10]} />
                <meshStandardMaterial color="#24292a" metalness={0.42} roughness={0.34} />
              </mesh>
            </group>
          );
        })}

        {/* Matching low ottoman: broad crown, walnut apron and another compact star. */}
        <group position={[0, 0, -1.12]}>
          <RoundedBox
            args={[0.99, 0.14, 0.77]}
            radius={0.075}
            smoothness={5}
            position={[0, 0.48, 0]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial map={loungeWalnutTexture} color="#c89a70" roughness={0.34} />
          </RoundedBox>
          <RoundedBox
            args={[0.97, 0.21, 0.75]}
            radius={0.11}
            smoothness={5}
            position={[0, 0.60, 0]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial map={loungeFabricTexture} color="#ffffff" roughness={0.94} />
          </RoundedBox>
          <mesh position={[0, 0.31, 0]} castShadow>
            <cylinderGeometry args={[0.07, 0.085, 0.18, 18]} />
            <meshStandardMaterial color="#c5cbca" metalness={0.88} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.19, 0]} castShadow>
            <cylinderGeometry args={[0.13, 0.14, 0.06, 20]} />
            <meshStandardMaterial color="#252a2b" metalness={0.65} roughness={0.28} />
          </mesh>
          {Array.from({ length: 5 }, (_, index) => {
            const angle = (index / 5) * Math.PI * 2;
            const endX = Math.cos(angle) * 0.38;
            const endZ = Math.sin(angle) * 0.34;
            return (
              <group key={`ottoman-star-spoke-${index}`}>
                <mesh castShadow>
                  <tubeGeometry
                    args={[
                      new CatmullRomCurve3([
                        new Vector3(0, 0.19, 0),
                        new Vector3(Math.cos(angle) * 0.21, 0.145, Math.sin(angle) * 0.18),
                        new Vector3(endX, 0.105, endZ),
                      ]),
                      8,
                      0.019,
                      8,
                      false,
                    ]}
                  />
                  <meshStandardMaterial color="#c8cfce" metalness={0.91} roughness={0.17} />
                </mesh>
                <mesh position={[endX, 0.09, endZ]} scale={[0.05, 0.032, 0.05]} castShadow>
                  <sphereGeometry args={[1, 10, 8]} />
                  <meshStandardMaterial color="#24292a" metalness={0.42} roughness={0.34} />
                </mesh>
              </group>
            );
          })}
        </group>
      </group>
      {/* Small walnut drinks cabinet in the far-right open corner. */}
      <group position={[3.98, 0, -1.02]}>
        <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.94, 0.56, 0.48]} />
          <meshStandardMaterial color="#382319" roughness={0.7} />
        </mesh>
        <mesh position={[0, 0.6, 0]} castShadow>
          <boxGeometry args={[1.02, 0.07, 0.54]} />
          <meshStandardMaterial color="#69442a" roughness={0.58} />
        </mesh>
        <mesh position={[0, 0.3, 0.246]}>
          <boxGeometry args={[0.82, 0.43, 0.02]} />
          <meshStandardMaterial color="#42291e" roughness={0.72} />
        </mesh>
        {[-0.27, 0, 0.27].map((x) => (
          <mesh key={`bar-inlay-${x}`} position={[x, 0.3, 0.26]}>
            <boxGeometry args={[0.01, 0.39, 0.006]} />
            <meshStandardMaterial color="#a48654" metalness={0.75} roughness={0.34} />
          </mesh>
        ))}
        <mesh position={[0, 0.64, 0.035]}>
          <boxGeometry args={[0.78, 0.014, 0.02]} />
          <meshStandardMaterial color="#b08a52" metalness={0.72} roughness={0.32} />
        </mesh>
      </group>
      {/* Full walnut record wall, with warm grazing light above the bays. */}
      <mesh position={[0, 4.55, -2.38]}>
        <boxGeometry args={[9.2, 0.13, 0.46]} />
        <meshStandardMaterial color="#6c472c" roughness={0.63} />
      </mesh>
      {[0.08, 1, 1.92, 2.84, 3.76].map((y) => (
        <mesh key={y} position={[0, y, -2.03]} castShadow receiveShadow>
          <boxGeometry args={[8.7, 0.12, 0.72]} />
          <meshStandardMaterial color="#69442a" roughness={0.62} />
        </mesh>
      ))}
      {[-4.16, 3.88].map((x) => (
        <mesh key={x} position={[x, 2.44, -2.07]} castShadow>
          <boxGeometry args={[0.1, 4.84, 0.7]} />
          <meshStandardMaterial color="#523522" roughness={0.68} />
        </mesh>
      ))}
      <mesh position={[0, 4.78, -1.63]}>
        <boxGeometry args={[8.1, 0.035, 0.05]} />
        <meshBasicMaterial color="#d6a963" />
      </mesh>
      {/* Repeated brass wash bars sit just inside the top of every record cubby. */}
      {[
        { row: 0, y: 4.72 },
        { row: 1, y: 3.8 },
        { row: 2, y: 2.88 },
        { row: 3, y: 1.96 },
        { row: 4, y: 1.04 },
      ].flatMap(({ row, y }) =>
        [-3, -1, 1, 3].map((x) => (
          <group key={`shelf-wash-${row}-${x}`} position={[x, y, -2.15]}>
            <mesh castShadow>
              <boxGeometry args={[1.2, 0.075, 0.2]} />
              <meshStandardMaterial color="#765632" metalness={0.72} roughness={0.34} />
            </mesh>
            <mesh position={[0, -0.041, 0.018]}>
              <boxGeometry args={[1.04, 0.018, 0.13]} />
              <meshStandardMaterial
                color="#f0d19a"
                emissive="#d99f56"
                emissiveIntensity={0.3}
                roughness={0.46}
              />
            </mesh>
            <pointLight position={[0, -0.12, 0.16]} intensity={1.35} distance={2.9} decay={2} color="#f5c982" />
          </group>
        )),
      )}
      {shelfPlacements.map((placement, index) => (
        placement.kind === 'cover'
          ? <ShelfCubby key={`cubby-${index}`} placement={placement} />
          : null
      ))}
      {shelfPageAlbums.map((album, index) => {
        const placement = shelfPlacements[index];
        if (!placement) return null;
        if (jacketIsInHand && album.id === selectedId) return null;
        if (placement.kind === 'spine') {
          return (
            <ShelfSpine
              key={album.id}
              album={album}
              position={placement.position}
              width={placement.halfWidth * 2}
              active={selectedId === album.id}
              onClick={canChooseAlbum(album.id) ? () => onSelect(album.id) : undefined}
            />
          );
        }
        return (
          <Jacket
            key={album.id}
            album={album}
            position={placement.position}
            active={selectedId === album.id}
            onClick={canChooseAlbum(album.id) ? () => onSelect(album.id) : undefined}
            scale={placement.scale}
          />
        );
      })}
      <SideRecordRacks albums={shelfPageAlbums} />
      {jacketIsInHand && (
        <group
          ref={jacketRef}
          position={phase === 'taking-sleeve' ? selectedShelfPosition : JACKET_HAND_POSITION}
          rotation={[0, phase === 'taking-sleeve' ? 0 : 0.06, 0]}
          scale={phase === 'taking-sleeve' ? selectedShelfScale : 0.78}
        >
          {phase === 'taking-sleeve' && selectedShelfPlacement?.kind === 'spine' ? (
            <ShelfSpine
              album={selected}
              position={[0, 0, 0]}
              width={selectedShelfPlacement.halfWidth * 2}
            />
          ) : (
            <Jacket album={selected} position={[0, 0, 0]} />
          )}
        </group>
      )}
      <JacketDisplayStand />
      {/* Walnut console supports the deck; its top meets the chassis base at y=0.43. */}
      <group position={[0.45, 0, 0.16]}>
        <mesh position={[0, 0.36, 0]} castShadow receiveShadow>
          <boxGeometry args={[3.16, 0.14, 2.4]} />
          <meshStandardMaterial color="#70482d" roughness={0.52} />
        </mesh>
        <mesh position={[0, 0.282, 0]}>
          <boxGeometry args={[2.78, 0.025, 2.04]} />
          <meshStandardMaterial color="#9b7145" metalness={0.18} roughness={0.48} />
        </mesh>
        <mesh position={[0, 0.18, 0]}>
          <boxGeometry args={[2.48, 0.19, 1.72]} />
          <meshStandardMaterial color="#4d3020" roughness={0.62} />
        </mesh>
        {[[-1.4, -1.04], [-1.4, 1.04], [1.4, -1.04], [1.4, 1.04]].map(([x, z]) => (
          <mesh key={`console-leg-${x}-${z}`} position={[x, 0.145, z]} castShadow receiveShadow>
            <boxGeometry args={[0.16, 0.29, 0.16]} />
            <meshStandardMaterial color="#573721" roughness={0.56} />
          </mesh>
        ))}
        <mesh position={[0, 0.205, 1.045]}>
          <boxGeometry args={[1.12, 0.11, 0.025]} />
          <meshStandardMaterial color="#68452d" roughness={0.54} />
        </mesh>
        <mesh position={[0, 0.083, 1.045]}>
          <boxGeometry args={[1.12, 0.09, 0.025]} />
          <meshStandardMaterial color="#68452d" roughness={0.54} />
        </mesh>
        {[-0.31, 0.31].map((x, index) => (
          <mesh key={`console-pull-${index}`} position={[x, index === 0 ? 0.205 : 0.083, 1.068]}>
            <boxGeometry args={[0.18, 0.018, 0.018]} />
            <meshStandardMaterial color="#b3925c" metalness={0.78} roughness={0.28} />
          </mesh>
        ))}
      </group>
      {/* Charcoal direct-drive deck with a machined platter and compact controls. */}
      <group position={[0.45, 0.63, 0.28]}>
        <mesh position={[0, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.82, 0.4, 2.25]} />
          <meshStandardMaterial color="#252a2d" metalness={0.38} roughness={0.42} />
        </mesh>
        <TurntableBrandMark />
        <mesh position={[0, 0.22, 0]}>
          <boxGeometry args={[2.74, 0.06, 2.17]} />
          <meshStandardMaterial color="#303639" metalness={0.48} roughness={0.36} />
        </mesh>
        <mesh position={[0, 0.253, 0]}>
          <boxGeometry args={[2.62, 0.008, 2.05]} />
          <meshStandardMaterial color="#202528" metalness={0.32} roughness={0.46} />
        </mesh>
        {/* Fine bright edge catches light without turning the chassis into a gold slab. */}
        {[-1.11, 1.11].map((z) => (
          <mesh key={`deck-edge-${z}`} position={[0, -0.13, z]}>
            <boxGeometry args={[2.68, 0.018, 0.012]} />
            <meshStandardMaterial color="#777b79" metalness={0.78} roughness={0.27} />
          </mesh>
        ))}
        {[-1.39, 1.39].map((x) => (
          <mesh key={`deck-side-edge-${x}`} position={[x, -0.13, 0]}>
            <boxGeometry args={[0.012, 0.018, 2.12]} />
            <meshStandardMaterial color="#777b79" metalness={0.78} roughness={0.27} />
          </mesh>
        ))}
        <group position={[-0.34, 0.235, -0.03]}>
          <mesh receiveShadow>
            <cylinderGeometry args={[0.92, 0.92, 0.09, 96]} />
            <meshStandardMaterial color="#777a78" metalness={0.88} roughness={0.24} />
          </mesh>
          <mesh position={[0, -0.039, 0]}>
            <cylinderGeometry args={[0.925, 0.925, 0.018, 96]} />
            <meshStandardMaterial color="#c0bdb4" metalness={0.9} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.049, 0]}>
            <cylinderGeometry args={[0.865, 0.865, 0.014, 96]} />
            <meshStandardMaterial color="#a3a39e" metalness={0.86} roughness={0.22} />
          </mesh>
          {/* Rubber mat sits just below the record and remains visible as a narrow rim. */}
          <mesh position={[0, 0.03, 0]}>
            <cylinderGeometry args={[0.795, 0.795, 0.018, 96]} />
            <meshStandardMaterial color="#171a1b" metalness={0.08} roughness={0.8} />
          </mesh>
          {Array.from({ length: 5 }, (_, i) => (
            <mesh key={`mat-groove-${i}`} position={[0, 0.040, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.58 + i * 0.042, 0.0018, 4, 96]} />
              <meshStandardMaterial color="#666866" metalness={0.24} roughness={0.62} transparent opacity={0.42} />
            </mesh>
          ))}
          <mesh position={[0, 0.053, 0]}>
            <cylinderGeometry args={[0.024, 0.024, 0.028, 24]} />
            <meshStandardMaterial color="#c4c1b8" metalness={0.9} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.068, 0]}>
            <cylinderGeometry args={[0.009, 0.009, 0.012, 20]} />
            <meshStandardMaterial color="#e1ddd1" metalness={0.86} roughness={0.18} />
          </mesh>
          <mesh position={[0, 0.055, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.886, 0.015, 8, 96]} />
            <meshStandardMaterial color="#d6d3ca" metalness={0.92} roughness={0.18} />
          </mesh>
          {Array.from({ length: 18 }, (_, i) => (
            <mesh key={`platter-machining-${i}`} position={[0, 0.058, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.34 + i * 0.027, 0.0015, 4, 96]} />
              <meshBasicMaterial color={i % 3 ? '#666a68' : '#e3e0d6'} transparent opacity={i % 3 ? 0.35 : 0.52} />
            </mesh>
          ))}
          {Array.from({ length: 48 }, (_, i) => {
            const angle = (Math.PI * 2 * i) / 48;
            return (
              <mesh
                key={`strobe-mark-${i}`}
                position={[Math.cos(angle) * 0.84, 0.061, Math.sin(angle) * 0.84]}
                rotation={[0, -angle, 0]}
              >
                <boxGeometry args={[0.027, 0.006, 0.009]} />
                <meshStandardMaterial color={i % 4 === 0 ? '#eeece4' : '#777a76'} metalness={0.72} roughness={0.25} />
              </mesh>
            );
          })}
          {isRecordOnPlatter && (
            <group ref={recordDiscRef} position={[0, 0.065, 0]}>
              <VinylDisc labelColor={selected.color} title={selected.title} artist={selected.artist} />
            </group>
          )}
        </group>
        {/* Start/stop key and speed selector, set into the front-left shoulder. */}
        <mesh position={[-1.03, 0.254, 0.76]} castShadow>
          <cylinderGeometry args={[0.115, 0.12, 0.035, 40]} />
          <meshStandardMaterial color="#aeb0ac" metalness={0.8} roughness={0.25} />
        </mesh>
        <mesh position={[-1.03, 0.278, 0.76]}>
          <cylinderGeometry args={[0.082, 0.082, 0.018, 40]} />
          <meshStandardMaterial color="#343a3b" metalness={0.5} roughness={0.28} />
        </mesh>
        <mesh position={[-0.88, 0.258, 0.85]}>
          <boxGeometry args={[0.34, 0.018, 0.16]} />
          <meshStandardMaterial color="#111516" metalness={0.25} roughness={0.54} />
        </mesh>
        {[-1.0, -0.88, -0.76].map((x, i) => (
          <mesh key={`speed-key-${i}`} position={[x, 0.274, 0.85]}>
            <boxGeometry args={[0.075, 0.025, 0.11]} />
            <meshStandardMaterial color={i === 1 ? '#b8b9b2' : '#7b807e'} metalness={0.74} roughness={0.25} />
          </mesh>
        ))}
        {/* Recessed pitch fader with fine reference ticks and a single blue status lamp. */}
        <mesh position={[1.08, 0.257, 0.16]}>
          <boxGeometry args={[0.105, 0.014, 0.88]} />
          <meshStandardMaterial color="#111516" metalness={0.22} roughness={0.62} />
        </mesh>
        <mesh position={[1.08, 0.267, 0.16]}>
          <boxGeometry args={[0.018, 0.009, 0.78]} />
          <meshStandardMaterial color="#8b8e88" metalness={0.8} roughness={0.3} />
        </mesh>
        {Array.from({ length: 9 }, (_, i) => (
          <mesh key={`pitch-tick-${i}`} position={[1.16, 0.263, -0.2 + i * 0.09]}>
            <boxGeometry args={[0.045, 0.004, i === 4 ? 0.026 : 0.015]} />
            <meshStandardMaterial color={i === 4 ? '#d2d0c7' : '#858780'} metalness={0.55} roughness={0.38} />
          </mesh>
        ))}
        <mesh position={[1.08, 0.282, 0.21]} castShadow>
          <boxGeometry args={[0.12, 0.035, 0.1]} />
          <meshStandardMaterial color="#c0c1bb" metalness={0.82} roughness={0.22} />
        </mesh>
        <mesh position={[0.73, 0.263, 0.91]}>
          <cylinderGeometry args={[0.021, 0.021, 0.009, 20]} />
          <meshStandardMaterial ref={strobeRef} color="#9ab2b5" emissive="#4a9eb0" emissiveIntensity={0.1} />
        </mesh>
        <mesh position={[0.92, 0.263, 0.91]}>
          <cylinderGeometry args={[0.018, 0.018, 0.009, 20]} />
          <meshStandardMaterial color="#b8a878" emissive="#bf9c4a" emissiveIntensity={playing ? 0.8 : 0.08} />
        </mesh>
        <mesh position={[0.92, 0.27, 0.91]}>
          <cylinderGeometry args={[0.008, 0.008, 0.004, 16]} />
          <meshBasicMaterial color={playing ? '#e9cb75' : '#524b3c'} />
        </mesh>
      </group>

      {handRecordIsVisible && (
        <group
          ref={handRecordRef}
          position={phase === 'extracting-vinyl' ? VINYL_EXTRACT_START : VINYL_EXTRACT_END}
          rotation={[phase === 'extracting-vinyl' ? Math.PI / 2 : 0, 0, 0]}
          scale={0.44}
        >
          <VinylDisc labelColor={selected.color} title={selected.title} artist={selected.artist} />
        </group>
      )}
      <group ref={armRef} position={[1.3, 1.02, 0.48]}>
        {/* Cast pivot housing, bearing cap and rear counterweight. */}
        <mesh position={[0, -0.012, 0]}>
          <cylinderGeometry args={[0.16, 0.19, 0.09, 32]} />
          <meshStandardMaterial color="#343a3b" metalness={0.74} roughness={0.25} />
        </mesh>
        <mesh position={[0, 0.044, 0]}>
          <cylinderGeometry args={[0.105, 0.105, 0.035, 32]} />
          <meshStandardMaterial color="#c1beb4" metalness={0.87} roughness={0.2} />
        </mesh>
        <mesh position={[0.25, 0.01, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.085, 0.085, 0.2, 28]} />
          <meshStandardMaterial color="#aaa99f" metalness={0.82} roughness={0.24} />
        </mesh>
        <mesh position={[0.34, 0.01, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.105, 0.105, 0.055, 28]} />
          <meshStandardMaterial color="#d0ccc0" metalness={0.88} roughness={0.2} />
        </mesh>
        <mesh position={[0.42, 0.01, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.07, 0.07, 0.1, 28]} />
          <meshStandardMaterial color="#85857f" metalness={0.8} roughness={0.27} />
        </mesh>
        <mesh>
          <tubeGeometry args={[TONEARM_CURVE, 40, 0.023, 10, false]} />
          <meshStandardMaterial color="#d0cdc3" metalness={0.91} roughness={0.2} />
        </mesh>
        <mesh position={[-0.66, 0.012, 0]}>
          <torusGeometry args={[0.034, 0.004, 6, 20]} />
          <meshStandardMaterial color="#e0ddd4" metalness={0.9} roughness={0.2} />
        </mesh>
        {/* Slim cartridge shell, perforation hints, and the moving stylus tip. */}
        <mesh position={[-1.065, 0.006, 0]} rotation={[0, 0, -0.08]} castShadow>
          <boxGeometry args={[0.2, 0.045, 0.085]} />
          <meshStandardMaterial color="#c5c1b7" metalness={0.86} roughness={0.22} />
        </mesh>
        {[-1.12, -1.075, -1.03].map((x) => (
          <mesh key={`headshell-hole-${x}`} position={[x, 0.03, 0]}>
            <cylinderGeometry args={[0.009, 0.009, 0.004, 12]} />
            <meshStandardMaterial color="#3c4141" metalness={0.5} roughness={0.35} />
          </mesh>
        ))}
        <mesh ref={stylusRef} position={[-1.1, -0.005, 0]}>
          <coneGeometry args={[0.012, 0.06, 8]} />
          <meshStandardMaterial color={needleDown ? '#d3b06c' : '#aaa59a'} metalness={0.68} roughness={0.24} />
        </mesh>
        {allowNeedleInteraction && (
          <mesh
            position={[-0.56, 0.045, 0]}
            onClick={(event) => {
              event.stopPropagation();
              onNeedleToggle();
            }}
            data-testid="hit-area-turntable-arm"
          >
            <boxGeometry args={[1.42, 0.24, 0.24]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
      </group>

      {/* A symmetrical pair of tall walnut cabinets with inset baffles and machined driver rings. */}
      {[-1, 1].map((side) => (
        <group key={`floor-speaker-${side}`} position={[side * 3.32, 1, -0.2]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[0.88, 1.84, 0.76]} />
            <meshStandardMaterial color="#382319" roughness={0.64} />
          </mesh>
          <mesh position={[0, 0, 0.386]} castShadow>
            <boxGeometry args={[0.77, 1.72, 0.035]} />
            <meshStandardMaterial color="#241c18" roughness={0.78} />
          </mesh>
          {[-0.38, 0.38].map((edge) => (
            <mesh key={`speaker-edge-${side}-${edge}`} position={[edge, 0, 0.409]}>
              <boxGeometry args={[0.018, 1.68, 0.012]} />
              <meshStandardMaterial color="#a17b4e" metalness={0.58} roughness={0.38} />
            </mesh>
          ))}
          {[
            { y: 0.57, outer: 0.14, cone: 0.095, tint: '#8d887b' },
            { y: 0.13, outer: 0.21, cone: 0.158, tint: '#555953' },
            { y: -0.47, outer: 0.29, cone: 0.224, tint: '#484d48' },
          ].map((driver, index) => (
            <group key={`speaker-driver-${side}-${index}`} position={[0, driver.y, 0.418]}>
              <mesh>
                <torusGeometry args={[driver.outer, 0.012, 8, 48]} />
                <meshStandardMaterial color="#b3945d" metalness={0.78} roughness={0.28} />
              </mesh>
              <mesh position={[0, 0, 0.001]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[driver.outer - 0.018, driver.outer - 0.018, 0.018, 48]} />
                <meshStandardMaterial color="#161817" metalness={0.22} roughness={0.58} />
              </mesh>
              <mesh position={[0, 0, 0.014]} scale={[1, 1, 0.2]}>
                <sphereGeometry args={[driver.cone, 32, 20]} />
                <meshStandardMaterial color={driver.tint} metalness={0.2} roughness={0.68} />
              </mesh>
              <mesh position={[0, 0, 0.055]}>
                <sphereGeometry args={[driver.cone * 0.23, 20, 14]} />
                <meshStandardMaterial color="#b99a63" metalness={0.66} roughness={0.34} />
              </mesh>
              {[-1, 1].map((studSide) => (
                <mesh key={`driver-stud-${index}-${studSide}`} position={[studSide * (driver.outer - 0.035), 0, 0.025]}>
                  <sphereGeometry args={[0.012, 10, 8]} />
                  <meshStandardMaterial color="#c2a36a" metalness={0.78} roughness={0.26} />
                </mesh>
              ))}
            </group>
          ))}
          <mesh position={[0, -0.79, 0.414]}>
            <boxGeometry args={[0.22, 0.045, 0.012]} />
            <meshStandardMaterial color="#090b0b" roughness={0.52} />
          </mesh>
          <mesh position={[0, -0.79, 0.422]}>
            <boxGeometry args={[0.17, 0.008, 0.008]} />
            <meshStandardMaterial color="#967747" metalness={0.72} roughness={0.3} />
          </mesh>
          <mesh position={[0, -0.88, 0.41]}>
            <boxGeometry args={[0.15, 0.018, 0.012]} />
            <meshStandardMaterial color="#b29259" metalness={0.7} roughness={0.32} />
          </mesh>
          <mesh position={[0, -0.9, 0]}>
            <boxGeometry args={[0.94, 0.12, 0.82]} />
            <meshStandardMaterial color="#65452f" roughness={0.48} />
          </mesh>
          {[-0.31, 0.31].map((foot) => (
            <mesh key={`speaker-spike-${side}-${foot}`} position={[foot, -0.98, 0]}>
              <cylinderGeometry args={[0.035, 0.022, 0.07, 12]} />
              <meshStandardMaterial color="#a58553" metalness={0.78} roughness={0.28} />
            </mesh>
          ))}
        </group>
      ))}
      <OrbitControls
        makeDefault
        target={[0, 1.28, -0.15]}
        minDistance={5.1}
        maxDistance={10}
        minPolarAngle={Math.PI * 0.25}
        maxPolarAngle={Math.PI * 0.49}
        minAzimuthAngle={-0.58}
        maxAzimuthAngle={0.58}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
      />
    </>
  );
}

export default function RecordRoom(props: RoomProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.6]}
      camera={{ position: [0, 2.4, 8.7], fov: 42, near: 0.1, far: 30 }}
      gl={{ antialias: true, alpha: false }}
      onCreated={({ gl }) => { gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1.1; }}
      fallback={<div className="loading-scene">3D ROOM IS LOADING</div>}
    >
      <RoomScene {...props} />
    </Canvas>
  );
}
