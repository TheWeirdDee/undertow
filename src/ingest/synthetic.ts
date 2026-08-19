/**
 * Synthetic layer: services, deployment windows, persistence footholds, an
 * infra ring, and a typosquat. Allowed as synthetic input for the
 * service/deployment layer as long as traversal results stay computed, not
 * scripted -- nothing here hardcodes a query answer; it only shapes the
 * graph the query layer traverses for real.
 */

import { naturalKeys } from '../lib/id.js';
import type {
  ServiceNode,
  LocationNode,
  InfraNode,
  PackageNode,
  ResolvedToEdge,
  HostsEdge,
  PersistedInEdge,
  SharesInfraEdge,
  TyposquatOfEdge,
} from './types.js';

const STILL_ACTIVE = '9999-12-31T00:00:00.000Z';
const DAY_MS = 24 * 60 * 60 * 1000;

function offsetDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * DAY_MS).toISOString();
}

/**
 * The scenario's compromise live window. This is the ONLY anchor for every
 * RESOLVED_TO window below -- deliberately NOT the compromised version's
 * real npm publish date (color-name@1.1.4 published in 2018; that's just
 * when an old, ordinary package happened to publish, not when anyone
 * decided it was compromised). The premise is a real-world-style incident:
 * a bad version live for a short window before detection. Real package,
 * real dependency chain, synthetic incident window layered on top.
 *
 * Every query that needs "was this resolved while the bad version was
 * live" must import and use this same constant, not a re-derived one, or
 * the temporal filter and the seed data can drift apart.
 */
export const INCIDENT_WINDOW = {
  start: '2026-08-01T00:00:00.000Z',
  end: '2026-08-11T00:00:00.000Z',
} as const;

export interface SyntheticInputs {
  /** Real chalk root version natural key -- most services resolve to this. */
  chalkVersionKey: string;
  /** Real debug root version natural key -- the "not exposed" chain. */
  debugVersionKey: string;
  /** Real, now-compromised version natural key (color-name in the default scenario). */
  compromisedVersionKey: string;
  /** Real natural key of the package being compromised, for the typosquat/infra ring. */
  compromisedPackageKey: string;
  /** Real handle of a maintainer on the compromised package (for the infra ring). */
  compromisedPackageMaintainerHandle: string;
}

export interface SyntheticGraph {
  services: ServiceNode[];
  locations: LocationNode[];
  infra: InfraNode[];
  typosquatPackage: PackageNode;
  resolvedTo: ResolvedToEdge[];
  hosts: HostsEdge[];
  persistedIn: PersistedInEdge[];
  sharesInfra: SharesInfraEdge[];
  typosquatOf: TyposquatOfEdge[];
}

export function buildSyntheticLayer(inputs: SyntheticInputs): SyntheticGraph {
  const {
    chalkVersionKey,
    debugVersionKey,
    compromisedVersionKey,
    compromisedPackageKey,
    compromisedPackageMaintainerHandle,
  } = inputs;

  const serviceNames = [
    'checkout-api',
    'billing-worker',
    'internal-cli',
    'admin-portal',
    'notifications-svc',
  ] as const;
  const services: ServiceNode[] = serviceNames.map((name) => ({
    naturalKey: naturalKeys.service(name),
    name,
  }));
  const svcKey = (name: (typeof serviceNames)[number]) => naturalKeys.service(name);

  // -- RESOLVED_TO: which service pinned which root version, and when --
  // Every window below is anchored to INCIDENT_WINDOW, not to color-name's
  // real (2018, narratively meaningless) publish date. The "resolved while
  // live" split this produces:
  //   checkout-api, billing-worker, internal-cli: window OVERLAPS
  //     INCIDENT_WINDOW -> exposed AND resolved while the bad version was
  //     live, via the real chalk -> ansi-styles -> color-convert ->
  //     color-name chain.
  //   admin-portal: window ENDS BEFORE INCIDENT_WINDOW.start -> exposed
  //     (same chalk dependency chain) but NOT resolved during the live
  //     window -- this is the genuine negative case q3 must exclude.
  //   notifications-svc: resolves debug, an unrelated real chain -> not
  //     exposed at all, excluded by q1 before q3's temporal filter even runs.
  const resolvedTo: ResolvedToEdge[] = [
    {
      serviceKey: svcKey('checkout-api'),
      versionKey: chalkVersionKey,
      validFrom: offsetDays(INCIDENT_WINDOW.start, -5),
      validTo: STILL_ACTIVE,
    },
    {
      serviceKey: svcKey('billing-worker'),
      versionKey: chalkVersionKey,
      validFrom: offsetDays(INCIDENT_WINDOW.start, 2),
      validTo: offsetDays(INCIDENT_WINDOW.start, 20),
    },
    {
      serviceKey: svcKey('internal-cli'),
      versionKey: chalkVersionKey,
      validFrom: INCIDENT_WINDOW.start,
      validTo: STILL_ACTIVE,
    },
    {
      serviceKey: svcKey('admin-portal'),
      versionKey: chalkVersionKey,
      validFrom: offsetDays(INCIDENT_WINDOW.start, -60),
      validTo: offsetDays(INCIDENT_WINDOW.start, -30),
    },
    {
      serviceKey: svcKey('notifications-svc'),
      versionKey: debugVersionKey,
      validFrom: offsetDays(INCIDENT_WINDOW.start, -90),
      validTo: STILL_ACTIVE,
    },
  ];

  // -- Persistence footholds: survive `npm uninstall` --
  // Only checkout-api and internal-cli get a foothold; billing-worker is
  // genuinely clean after remediation, so the money shot has real contrast
  // (3 exposed -> remediate -> 2 still poisoned, 1 actually clean) instead
  // of a trivially "everything stays red" result.
  const locations: LocationNode[] = [
    { naturalKey: naturalKeys.location('checkout-api', '.claude/'), path: '.claude/', kind: 'persistence' },
    { naturalKey: naturalKeys.location('internal-cli', '.vscode/'), path: '.vscode/', kind: 'persistence' },
  ];
  const hosts: HostsEdge[] = [
    { serviceKey: svcKey('checkout-api'), locationKey: locations[0]!.naturalKey },
    { serviceKey: svcKey('internal-cli'), locationKey: locations[1]!.naturalKey },
  ];
  const persistedIn: PersistedInEdge[] = [
    { versionKey: compromisedVersionKey, locationKey: locations[0]!.naturalKey },
    { versionKey: compromisedVersionKey, locationKey: locations[1]!.naturalKey },
  ];

  // -- Infra ring + typosquat, anchored on the real compromised-package maintainer --
  // A synthetic typosquat package ("color-name" -> "colorname-utils") shares
  // a synthetic CI key with the real compromised package's real maintainer,
  // modeling the "one CI breach, tied to a look-alike package" pattern the
  // brief describes -- the maintainer and the compromised package are real,
  // the shared-infra fact and the typosquat package are the allowed
  // synthetic layer.
  const infraKey = naturalKeys.infra('ci_key', 'shared-ci-token-7f3a');
  const infra: InfraNode[] = [{ naturalKey: infraKey, kind: 'ci_key', ref: 'shared-ci-token-7f3a' }];

  const typosquatName = 'colorname-utils';
  const typosquatPackage: PackageNode = {
    naturalKey: naturalKeys.package('npm', typosquatName),
    name: typosquatName,
    ecosystem: 'npm',
  };
  const typosquatOf: TyposquatOfEdge[] = [
    { packageKey: typosquatPackage.naturalKey, targetPackageKey: compromisedPackageKey, distance: 2 },
  ];

  const maintainerKey = naturalKeys.maintainer(compromisedPackageMaintainerHandle);
  const sharesInfra: SharesInfraEdge[] = [
    { maintainerKey, infraKey },
    { packageKey: typosquatPackage.naturalKey, infraKey },
  ];

  return {
    services,
    locations,
    infra,
    typosquatPackage,
    resolvedTo,
    hosts,
    persistedIn,
    sharesInfra,
    typosquatOf,
  };
}
