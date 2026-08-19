/** Plain-object node/edge shapes built up in memory before being MERGE-written. */

export interface PackageNode {
  naturalKey: string;
  name: string;
  ecosystem: 'npm';
}

export interface VersionNode {
  naturalKey: string;
  packageName: string;
  version: string;
  publishedAt: string; // ISO 8601 -- this engine has no datetime type, strings only
  isCompromised: boolean;
}

export interface ServiceNode {
  naturalKey: string;
  name: string;
}

export interface MaintainerNode {
  naturalKey: string;
  handle: string;
}

export interface InfraNode {
  naturalKey: string;
  kind: 'ci_key' | 'registry_account' | 'publish_token';
  ref: string;
}

export interface LocationNode {
  naturalKey: string;
  path: '.claude/' | '.vscode/';
  kind: 'persistence';
}

export interface DependsOnEdge {
  fromVersionKey: string; // dependent
  toVersionKey: string; // dependency
}

export interface ResolvedToEdge {
  serviceKey: string;
  versionKey: string;
  validFrom: string;
  validTo: string; // sentinel '9999-12-31T00:00:00.000Z' means "still active"
}

export interface MaintainsEdge {
  maintainerKey: string;
  packageKey: string;
}

export interface PublishedEdge {
  maintainerKey: string;
  versionKey: string;
}

export interface SharesInfraEdge {
  // one of maintainerKey/packageKey is set, per spec #2 (Maintainer or Package -> Infra)
  maintainerKey?: string;
  packageKey?: string;
  infraKey: string;
}

export interface TyposquatOfEdge {
  packageKey: string;
  targetPackageKey: string;
  distance: number;
}

export interface PersistedInEdge {
  versionKey: string;
  locationKey: string;
}

export interface HostsEdge {
  serviceKey: string;
  locationKey: string;
}

export interface IngestGraph {
  packages: PackageNode[];
  versions: VersionNode[];
  services: ServiceNode[];
  maintainers: MaintainerNode[];
  infra: InfraNode[];
  locations: LocationNode[];

  dependsOn: DependsOnEdge[];
  resolvedTo: ResolvedToEdge[];
  maintains: MaintainsEdge[];
  published: PublishedEdge[];
  sharesInfra: SharesInfraEdge[];
  typosquatOf: TyposquatOfEdge[];
  persistedIn: PersistedInEdge[];
  hosts: HostsEdge[];
}
