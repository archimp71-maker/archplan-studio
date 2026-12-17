export type AppMode = 'study' | 'practice';
export type ModuleId =
  | 'process'
  | 'taxonomy'
  | 'site'
  | 'program'
  | 'zoning'
  | 'massing'
  | 'concept'
  | 'reference'
  | 'export';
export type ZoneCode = 'Z1' | 'Z2' | 'Z3' | 'Z4' | 'Z5';

export interface SubTypeItem {
  name: string;
  law: string;
  coreSpace: string;
  planningPoint: string;
}

export interface MidTypeItem {
  code: string;
  name: string;
  subs: SubTypeItem[];
}

export interface MajorTypeItem {
  code: string;
  name: string;
  mids: MidTypeItem[];
}

export interface ReverseMapItem {
  facilityGroup: string;
  legalUse: string;
  typeCodes: string;
}

export interface SameTypeDiffLawItem {
  buildingType: string;
  criterion: string;
  result: string;
}

export interface AreaThresholdItem {
  buildingType: string;
  neighborhoodUse: string;
  criterion: string;
  limitSqm: number | null;
  exceededUse: string;
}

export interface ConceptLinkItem {
  majorGroup: string;
  recommendedConcepts: string;
}

export interface TaxonomyData {
  counts: { majors: number; mids: number; subs: number };
  majors: MajorTypeItem[];
  reverseMap: ReverseMapItem[];
  sameTypeDiffLaw: SameTypeDiffLawItem[];
  areaThresholds: AreaThresholdItem[];
  conceptLinks: ConceptLinkItem[];
}

export interface RoomItem {
  id: string;
  zone: ZoneCode;
  zoneLabel: string;
  name: string;
  qty: number;
  unitArea: number;
  note: string;
  // Optional occupancy-based (사용인원 기반) calculation fields
  calcMode?: 'fixed' | 'per_person';
  persons?: number;
  sqmPerPerson?: number;
  legalMinSqmPerPerson?: number;
  lawRef?: string;
}

export interface RawRoomItem {
  zone: string;
  zoneLabel: string;
  name: string;
  qty: number;
  unitArea: number;
  subtotal: number;
  note: string;
}

export interface ZoningNodeItem {
  id: string;
  label: string;
  zone: ZoneCode | 'ENT' | 'SVC';
  floor: 'B1' | '1F' | '2F' | '3F+' | 'RF';
  x: number;
  y: number;
}

export interface ZoningEdgeItem {
  id: string;
  from: string;
  to: string;
  type: 'main' | 'adjacent' | 'controlled';
}

export interface ZoningInfo {
  horizontal: string;
  vertical: string;
  circulation: string;
  adjacency: string;
  mermaid: string;
  nodes?: ZoningNodeItem[];
  edges?: ZoningEdgeItem[];
}

export interface VariantItem {
  sub: string;
  programChange: string;
  zoningChange: string;
}

export interface ProgramModel {
  code: string;
  majorCode: string;
  title: string;
  baseModel: string;
  applicableSubs: string;
  rooms: RawRoomItem[];
  netArea: number;
  grossingFactor: number;
  grossingArea: number;
  grossArea: number;
  externalNote: string;
  externalArea: number;
  zoning: ZoningInfo;
  variants: VariantItem[];
}

export interface ProgramsData {
  count: number;
  grossingRanges: { major: string; representative: string; factorRange: string; efficiency: string; note: string }[];
  unitStandards: { category: string; unit: string; note: string }[];
  models: ProgramModel[];
}

export interface MindmapNode {
  t: string;
  d?: string | string[];
  c?: MindmapNode[];
}

export interface ProcessData {
  research: MindmapNode;
  master30: MindmapNode;
  conceptDef: MindmapNode;
  concept7: MindmapNode;
  conceptTypes6: MindmapNode;
  hierarchy7: MindmapNode;
  designDerivation6: MindmapNode;
}

export interface SiteParams {
  zoningDistrictId?: string;
  parkingStandardId?: string;
  siteArea: number;
  bcrLimit: number; // 건폐율 %
  farLimit: number; // 용적률 %
  floorsAbove: number;
  parkingPerSqm: number; // 1대당 연면적 기준 (예: 150㎡당 1대)
}

export interface DesignPrinciple {
  id: string;
  code: string;
  title: string;
  description: string;
}

export interface DesignElementRow {
  id: string;
  code: string;
  category: '대지' | '매스' | '외피' | '공간' | '세부';
  principleCode: string;
  element: string;
  spec: string;
}

export interface ConceptWorksheet {
  projectIssues: string;
  problemStatement: string;
  conceptStatement: string;
  primaryConceptType: string;
  chingKeywords: string;
  principles: DesignPrinciple[];
  elements: DesignElementRow[];
}

export interface Point2D {
  x: number;
  y: number;
}

export interface RegistryRiskItem {
  section: '표제부' | '갑구' | '을구';
  level: 'high' | 'medium' | 'ok';
  title: string;
  detail: string;
}

export interface RegistryAnalysis {
  fileName: string;
  rawText: string;
  address: string;
  landCategory: string; // 지목 (대, 전, 답, 임야 등)
  areaSqm: number | null;
  ownershipSummary: string;
  encumbranceSummary: string;
  risks: RegistryRiskItem[];
  llmReview?: string;
}

export interface CadastralData {
  fileName?: string;
  imageDataUrl?: string;
  parcelMeters: Point2D[];
  areaSqm: number;
  northAngleDeg: number;
}

export interface MassingSettings {
  frontSetback: number; // 전면(도로) 이격 m
  sideSetback: number;  // 측면 인접대지 이격 m
  rearSetback: number;  // 후면(북측) 이격 m
  floorHeight: number;  // 층고 m
  podiumFloors: number; // 저층 포디엄 층수
  towerInset: number;   // 상층부 추가 후퇴 m
  applySolarSetback: boolean; // 정북방향 일조권 사선제한 적용
  sketchImageDataUrl?: string;
  massSnapshotDataUrl?: string;
  designDevNotes: string;
  llmDesignProposal?: string;
}

export interface LocalLLMConfig {
  provider: 'ollama' | 'openai_compat';
  endpoint: string;
  model: string;
}

export interface ReferenceFileItem {
  name: string;
  relPath: string;
  fullPath: string;
  stage: string;
  media: string;
  ext: string;
  size: number;
  isImage: boolean;
}

export type StudioStepId = 'input' | 'plan' | 'design' | 'output';

export interface BriefRoomSpec {
  name: string;
  area: number;
  qty: number;
  zone: ZoneCode;
}

export type BriefFieldKey =
  | 'projectName'
  | 'clientName'
  | 'location'
  | 'modelCode'
  | 'zoningDistrict'
  | 'siteArea'
  | 'grossArea'
  | 'bcrLimit'
  | 'farLimit'
  | 'floors'
  | 'floorHeight'
  | 'parking'
  | 'concept'
  | 'envInputs'
  | 'rooms';

export interface BriefExtractedField {
  key: BriefFieldKey;
  label: string;
  targetSection: string;
  found: boolean;
  displayValue: string;
  evidence?: string;
}

export interface BriefAnalysis {
  sourceName: string;
  rawText: string;
  inferredModelCode: string;
  targetGrossArea: number | null;
  targetSiteArea: number | null;
  targetFloors: number | null;
  maxBcrOverride: number | null;
  maxFarOverride?: number | null;
  targetBasementFloors?: number | null;
  targetFloorHeight?: number | null;
  maxHeightMeters?: number | null;
  targetParkingCount?: number | null;
  extractedTitle?: string | null;
  extractedClient?: string | null;
  extractedLocation?: string | null;
  extractedZoningDistrictId?: string | null;
  extractedZoningName?: string | null;
  extractedConceptStatement?: string | null;
  extractedEnvInputs?: Record<string, string>;
  extractedFields?: BriefExtractedField[];
  extractedCount?: number;
  totalFieldCount?: number;
  certifications: string[];
  keyGuidelines: string[];
  penalties: string[];
  requestedRooms: BriefRoomSpec[];
  conflicts: string[];
}

export interface RagDocument {
  id: string;
  name: string;
  kind: 'ordinance' | 'brief' | 'registry' | 'land_plan';
  text: string;
  addedAt: string;
}

export interface DesignAlternative {
  id: string;
  name: string;
  createdAt: string;
  note: string;
  floorsAbove: number;
  massing: MassingSettings;
  layoutType: 'double_loaded' | 'single_loaded' | 'central_core';
  bcrPct: number;
  farPct: number;
  grossArea: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actionsApplied?: string[];
  citations?: string[];
  timestamp: string;
}

export interface JibunLookupResult {
  ok: boolean;
  address: string;
  lat: number | null;
  lon: number | null;
  zoningName: string;
  parcelMeters: Point2D[];
  nearby: { roads: string[]; parks: string[]; schools: string[]; transit: [] | string[] };
  source: string;
  error?: string;
}

export interface ProjectState {
  projectName: string;
  clientName: string;
  location: string;
  selectedModelCode: string;
  site: SiteParams;
  vworldKey?: string;
  jibunMeta?: { lat: number | null; lon: number | null; source: string; zoningName?: string };
  brief?: BriefAnalysis;
  envInputs?: Record<string, string>;
  extraEnvIds?: string[];
  ragDocs?: RagDocument[];
  selectedConceptRefIds?: string[];
  planLayoutType?: 'double_loaded' | 'single_loaded' | 'central_core';
  corridorWidth?: number;
  alternatives?: DesignAlternative[];
  chatHistory?: ChatMessage[];
  registry?: RegistryAnalysis;
  cadastral?: CadastralData;
  massing?: MassingSettings;
  llmConfig?: LocalLLMConfig;
  referenceFolderPath?: string;
  rooms: RoomItem[];
  programSourceNote?: string;
  grossingFactor: number;
  zoning: ZoningInfo;
  concept: ConceptWorksheet;
  stepChecks: Record<string, boolean>;
  stepMemos: Record<string, string>;
  designStudy?: DesignStudyState;
  conceptMoodboard?: ConceptRefItem[];
}

// ======================== v3.2 DESIGN STUDY (sketch / photo / drawing → vector → 3D) ========================
export type StudySourceKind = 'sketch' | 'photo' | 'drawing';
export type StudyRole = 'line' | 'mass' | 'site' | 'zone' | 'axis' | 'ignore';

export interface StudyPath {
  id: string;
  pts: Point2D[]; // image pixel coordinates (y down)
  closed: boolean;
  color: string; // detected stroke / fill color (hex)
  role: StudyRole;
  zone?: ZoneCode; // when role === 'zone'
  floors?: number; // when role === 'mass'
  label?: string;
  areaPx?: number;
}

export interface StudySource {
  id: string;
  name: string;
  kind: StudySourceKind;
  imageDataUrl: string; // downscaled working image
  width: number;
  height: number;
  metersPerPx: number;
  offsetM: Point2D; // translation (scene meters) applied after scaling, centroid-aligned
  rotationDeg: number;
  paths: StudyPath[];
  detail: number; // 1..10
  orthoSnap: boolean;
  createdAt: string;
  aiReading?: string;
}

export interface StudyImport {
  id: string;
  host: BridgeHost;
  at: string;
  note: string;
  polylines: { pts: [number, number, number][]; closed: boolean }[];
}

export interface DesignStudyState {
  sources: StudySource[];
  activeSourceId?: string;
  imports?: StudyImport[];
  planArrange?: 'stacked' | 'side_by_side';
  autoSync?: boolean;
  visionModel?: string;
}

// ======================== v3.2 BRIDGE (plugins/BRIDGE_PROTOCOL.md) ========================
export type BridgeHost = 'sketchup' | 'cad' | 'revit';
export type SceneGroupId = 'site' | 'mass' | 'zoning' | 'program' | 'plan' | 'study';

export type SceneItem =
  | { t: 'pline'; name?: string; pts: [number, number, number][]; closed: boolean }
  | {
      t: 'prism';
      name?: string;
      pts: [number, number][];
      z0: number;
      z1: number;
      meta?: { zone?: string; area?: number; floor?: string; room?: string };
    }
  | { t: 'text'; name?: string; at: [number, number, number]; text: string; h: number };

export interface SceneLayer {
  name: string;
  color: [number, number, number];
  aci: number;
  alpha?: number;
  items: SceneItem[];
}

export interface SceneGroup {
  id: SceneGroupId;
  label: string;
  levels?: { name: string; z: number }[];
  layers: SceneLayer[];
}

export interface BridgeScene {
  schema: 'archplan.scene/1';
  units: 'm';
  revision: number;
  project: { name: string; buildingType: string; location: string; generatedAt: string; appVersion: string };
  groups: SceneGroup[];
}

export interface BridgeHostStatus {
  connected: boolean;
  lastSeen: number | null;
  product: string;
  pluginVersion: string;
  lastAck: { seq: number; ok: boolean; message: string; at: number } | null;
  pending: number;
}

export interface BridgeStatus {
  ok: boolean;
  port: number | null;
  revision?: number;
  bridgeDir?: string;
  hosts: Partial<Record<BridgeHost, BridgeHostStatus>>;
  selections?: StudyImport[];
}

export interface PluginDetectResult {
  pluginsDir: string;
  bundled: { sketchup: boolean; sketchupRbz: boolean; cad: boolean; cadBundle: boolean; revitYears: string[]; revitTemplate: boolean };
  sketchup: { versions: { version: string; dir: string; installed: boolean }[]; rbz: string };
  cad: { autocadBundleInstalled: boolean; autodeskDetected: boolean; lspPath: string; lspInstalled: boolean };
  revit: { year: string; detected: boolean; bundled: boolean; installed: boolean }[];
}

export interface PluginInstallResult {
  ok: boolean;
  installed?: string[];
  note?: string;
  error?: string;
  lspPath?: string;
  rbz?: string;
  results?: Record<string, PluginInstallResult>;
}

export type WebMediaCategory = 'all' | 'architecture' | 'sculpture' | 'geometry' | 'material';

export interface WebMediaItem {
  id: string;
  title: string;
  creator: string;
  source: 'Openverse' | 'Cleveland' | 'AIC' | 'Wikimedia' | 'Local';
  license: string;
  licenseUrl?: string;
  landingUrl?: string;
  thumbUrl: string;
  fullUrl: string;
  width?: number;
  height?: number;
  category: WebMediaCategory;
}

export interface PaletteColor {
  hex: string;
  pct: number;
  materialHint: string;
}

export interface RefVisualAnalysis {
  palette: PaletteColor[];
  materials: string[];
  formTendency: string;
  lightTendency: string;
  designPrompt: string;
}

export interface ConceptRefItem {
  id: string;
  title: string;
  category: WebMediaCategory;
  source: WebMediaItem['source'];
  creator?: string;
  license?: string;
  landingUrl?: string;
  localPath?: string;
  imageDataUrl: string;
  memo: string;
  analysis?: RefVisualAnalysis;
  addedAt: string;
}

declare global {
  interface Window {
    archplanAPI?: {
      isElectron: boolean;
      exportPDF: (defaultFilename: string) => Promise<{ ok: boolean; filePath?: string; canceled?: boolean; error?: string }>;
      saveProject: (filename: string, content: string) => Promise<{ ok: boolean; filePath?: string; canceled?: boolean }>;
      openProject: () => Promise<{ ok: boolean; filePath?: string; content?: string; canceled?: boolean }>;
      refPickFolder?: (defaultPath?: string) => Promise<{ ok: boolean; folderPath?: string; canceled?: boolean }>;
      refInitFolders?: (baseDir: string) => Promise<{ ok: boolean; baseDir?: string; created?: number; error?: string }>;
      refScanFolder?: (baseDir: string) => Promise<{ ok: boolean; exists: boolean; files: ReferenceFileItem[]; error?: string }>;
      refReadImage?: (fullPath: string) => Promise<{ ok: boolean; dataUrl?: string; error?: string }>;
      refImportFiles?: (baseDir: string, stage: string, media: string) => Promise<{ ok: boolean; copied?: number; targetDir?: string; canceled?: boolean; error?: string }>;
      openPath?: (targetPath: string) => Promise<{ ok: boolean; error?: string }>;
      openExternal?: (url: string) => Promise<{ ok: boolean }>;
      lookupJibun?: (address: string, vworldKey?: string) => Promise<JibunLookupResult>;
      bridgeStatus?: () => Promise<BridgeStatus>;
      bridgePublish?: (scene: BridgeScene) => Promise<{ ok: boolean; revision?: number }>;
      bridgeEnqueue?: (
        host: BridgeHost | 'all',
        action: 'build' | 'clear' | 'ping',
        groups?: SceneGroupId[],
        clear?: boolean
      ) => Promise<{ ok: boolean; commands?: { seq: number; host: BridgeHost }[]; error?: string }>;
      bridgeMcp?: (msg: unknown) => Promise<unknown>;
      onBridgeEvent?: (cb: (payload: { evt: Record<string, unknown>; status: BridgeStatus }) => void) => () => void;
      pluginsDetect?: () => Promise<PluginDetectResult | null>;
      pluginsInstall?: (host: BridgeHost | 'all', years?: string[]) => Promise<PluginInstallResult>;
      pluginsUninstall?: (host: BridgeHost) => Promise<{ ok: boolean }>;
      pluginsOpenFolder?: (which: 'bundle' | 'bridge' | 'cad') => Promise<{ ok: boolean; error?: string; path?: string }>;
      saveTextFile?: (
        filename: string,
        content: string,
        filters?: { name: string; extensions: string[] }[]
      ) => Promise<{ ok: boolean; filePath?: string; canceled?: boolean }>;
      searchWebMedia?: (req: {
        query: string;
        category: WebMediaCategory;
        limit?: number;
      }) => Promise<{ ok: boolean; items: WebMediaItem[]; sources: string[]; error?: string }>;
      downloadWebMedia?: (req: {
        url: string;
        fallbackUrl?: string;
        filename: string;
        saveDir?: string;
        meta?: Record<string, unknown>;
      }) => Promise<{ ok: boolean; filePath?: string; dataUrl?: string; error?: string }>;
    };
  }
}
