/**
 * Obituario – UI messages in English and Spanish (NFR-07).
 *
 * `es` is typed as `Messages` (the shape of `en`), so a missing, extra or
 * mistyped key is a compile error. Migration plans themselves are EARS
 * requirements generated in English by the core; the dialog says so.
 */

import type { ArchiveErrorCode } from '../core/archiveLimits.js';
import type { Ecosystem, EolStatus, EvidenceKind, SupportTier } from '../core/models.js';

export type Locale = 'en' | 'es';
export const LOCALES: readonly Locale[] = ['en', 'es'];
export const LOCALE_STORAGE_KEY = 'obituario.locale';

/** First supported language in the browser's preference list, else English. */
export function detectLocale(languages: readonly string[] | undefined): Locale {
  for (const tag of languages ?? []) {
    const base = tag.toLowerCase().split('-')[0];
    if (base === 'es') return 'es';
    if (base === 'en') return 'en';
  }
  return 'en';
}

/** Reads a stored choice; storage can be missing or throw (private browsing). */
export function readStoredLocale(storage: Pick<Storage, 'getItem'> | undefined): Locale | null {
  try {
    const value = storage?.getItem(LOCALE_STORAGE_KEY);
    return value === 'en' || value === 'es' ? value : null;
  } catch {
    return null;
  }
}

export function storeLocale(storage: Pick<Storage, 'setItem'> | undefined, locale: Locale): void {
  try {
    storage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Not persisting the choice is harmless.
  }
}

/** Labels for one product's lifecycle dates, where the generic ones would mislead. */
export interface LifecycleTerms {
  eol: string;
  eolEnded: string;
  supportUntil: string;
  supportEnded: string;
  extendedUntil: string;
  /** One sentence saying what the countdown measures, citing the source host. */
  basis: (host: string) => string;
}

const enPlural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const esPlural = enPlural;

const en = {
  skipLink: 'Skip to the notices',
  title: 'Obituario',
  tagline: 'A candlelit broadsheet of premonitions for your dependencies',
  edition: (date: string) => `Evening edition · ${date}`,
  languageLabel: 'Language',
  languageNames: { en: 'English', es: 'Español' } satisfies Record<Locale, string>,
  form: {
    heading: 'Bring a repository to the press',
    githubLabel: 'Public GitHub repository',
    githubPlaceholder: 'https://github.com/owner/repo',
    githubHint: 'Public repositories only. Files are read from GitHub at one fixed commit, without any token.',
    githubSubmit: 'Print edition',
    localHeading: 'Or read from this computer',
    zipLabel: 'ZIP archive',
    folderLabel: 'Folder',
    localHint: 'Read inside this browser. Nothing is uploaded.',
    demo: 'Read the demo edition',
    demoHint: 'Works offline, with lifecycle data recorded from endoflife.date.',
  },
  phase: {
    fetching: 'Fetching the repository from GitHub…',
    reading: 'Reading the files…',
    consulting: 'Consulting endoflife.date and provider calendars…',
  } satisfies Record<'fetching' | 'reading' | 'consulting', string>,
  status: {
    dead: 'Deceased',
    critical: 'Critical',
    endangered: 'Endangered',
    alive: 'Alive',
    unknown: 'Unknown',
  } satisfies Record<EolStatus, string>,
  ecosystem: {
    nodejs: 'Node.js runtime',
    python: 'Python runtime',
    go: 'Go toolchain',
    ruby: 'Ruby runtime',
    dotnet: '.NET runtime',
    docker: 'Container base image',
    'github-actions': 'GitHub Actions',
    'aws-lambda': 'AWS Lambda runtime',
    'ai-model': 'AI model',
    php: 'PHP runtime',
    database: 'Database server',
    npm: 'npm package',
  } satisfies Record<Ecosystem, string>,
  /** What a location says about the version. "version" is a declared version. */
  evidence: {
    version: 'Declared version',
    requirement: 'Version requirement',
    platform: 'Composer platform target',
    documented: 'Documented requirement',
    lockfile: 'Resolved in lockfile',
  } satisfies Record<EvidenceKind | 'version', string>,
  requirements: {
    heading: 'Requirements on record',
    intro: 'Each one states a minimum or a range, not the version that is installed, so no end of life is counted for it.',
    count: (n: number) => `${enPlural(n, 'requirement', 'requirements')} on record`,
    orLater: (version: string) => `${version} or later`,
    asWritten: 'As written',
    notInterpreted: 'Not interpreted: the wording is shown as written, and no end of life is evaluated.',
  },
  verdict: {
    noEndOfSupport: 'Scan complete. No version checked is past its end of life or reaches it within a year.',
    noEndOfSupportKnown: 'Scan complete. No version with lifecycle data is past its end of life or reaches it within a year.',
    unconfirmedTitle: 'Support status could not be confirmed',
    unconfirmedBody: 'No lifecycle data was found for any version checked, so none is reported as supported or as out of support. Check these versions with their maintainers.',
    unconfirmedSome: (n: number) =>
      `Support status could not be confirmed for ${enPlural(n, 'version', 'versions')}: no lifecycle data was found. ${n === 1 ? 'It is' : 'They are'} marked Unknown.`,
    requirementsOnlyTitle: 'Only version requirements were found',
    requirementsOnlyBody: 'The scanned files state a minimum or a range, not the version that runs, so there is no end of life to count down. Pin a version, for example in .php-version, .tool-versions or composer.json config.platform, to get a countdown.',
  },
  results: {
    heading: 'Notices',
    examined: (n: number) => `${enPlural(n, 'declaration', 'declarations')} examined`,
    empty: 'We found no versions Obituario can evaluate in the scanned files.',
    emptyHint: 'Obituario reads version declarations such as .nvmrc, .python-version, .php-version and .tool-versions, the engines field in package.json, direct dependencies resolved in package-lock.json, composer.json, Dockerfiles, Compose files, GitHub Actions workflows, AWS Lambda templates and AI model IDs, plus PHP, MySQL and MariaDB requirements labelled as such in a README. A project without them has nothing to count down.',
    again: 'Read another repository',
    leadKicker: 'Next end of life',
    summaryLabel: 'Notices by status',
  },
  countdown: {
    diedAgo: (n: number) => `Died ${enPlural(n, 'day', 'days')} ago`,
    today: 'Reaches end of life today',
    remain: (n: number) => `${enPlural(n, 'day', 'days')} remain`,
    deadUndated: 'End of life confirmed; date not recorded',
    noEolPlanned: 'No end of life announced',
    noData: 'No lifecycle data found',
  },
  finding: {
    eol: 'End of life',
    supportUntil: 'Active support until',
    supportEnded: 'Active support ended',
    extendedUntil: 'Extended support until',
    declaredAt: 'Declared at',
    source: 'Source',
    plan: 'Read the migration plan',
    planFor: (name: string, kind: string) => `Read the migration plan for ${name}, ${kind}`,
  },
  dialog: {
    title: (name: string) => `Migration plan: ${name}`,
    note: 'Requirements in EARS notation, written in English.',
    copy: 'Copy as Markdown',
    copied: 'Copied to the clipboard',
    copyFailed: 'Copy failed; select the text instead',
    download: 'Download Markdown',
    downloaded: (file: string) => `Downloaded as ${file}`,
    downloadFailed: 'Download failed; use Copy as Markdown instead',
    close: 'Close',
  },
  policy: {
    tier: {
      regular: 'Supported: regular patches',
      important: 'Supported: important fixes and security patches',
      security: 'Supported: security patches only',
      unsupported: 'No longer supported',
    } satisfies Record<SupportTier, string>,
    line: 'Release line',
    basis: (publisher: string, line: string) =>
      `Classified by ${publisher}'s supported-versions policy for the ${line} release line, from ${publisher}'s published releases. ${publisher} publishes no end-of-life dates, so there is no countdown.`,
  },
  unconfirmed: {
    heading: 'Support unconfirmed',
    intro: (n: number) =>
      `No reliable lifecycle data is available for ${n === 1 ? 'this package' : 'these packages'}, so ${n === 1 ? 'its' : 'their'} support is not confirmed. ${n === 1 ? 'It is' : 'They are'} not counted above.`,
    nodeUnknown: 'Node.js runtime: the installed version is unknown. No scanned file declares the Node.js version this project runs on.',
    disclosed: (n: number) => `Support is unconfirmed for ${enPlural(n, 'npm package', 'npm packages')}: no reliable lifecycle data.`,
  },
  intro: {
    eyebrow: 'The press of premonitions',
    copy: 'Some stories are not over yet.',
    enter: 'Enter the press',
  },
  press: {
    idleTitle: 'The press is inked and waiting',
    idleBody: 'Give it a public GitHub repository, a ZIP or a folder, or print the demo edition. Each notice gives its countdown, the exact file and line, its source and a migration plan.',
  },
  /**
   * Products whose endoflife.date dates mean something narrower than the
   * generic labels. Ubuntu, per endoflife.date's columns and Canonical's
   * release-cycle page: `support` ends hardware and maintenance updates, `eol`
   * ends standard security maintenance, and `extendedSupport` ends Expanded
   * Security Maintenance (ESM) through Ubuntu Pro.
   */
  lifecycleTerms: {
    ubuntu: {
      eol: 'Standard security maintenance ends',
      eolEnded: 'Standard security maintenance ended',
      supportUntil: 'Hardware and maintenance updates until',
      supportEnded: 'Hardware and maintenance updates ended',
      extendedUntil: 'Expanded Security Maintenance (Ubuntu Pro) until',
      basis: (host: string) => `The countdown runs to the end of standard security maintenance, as listed by ${host}. Expanded Security Maintenance is separate coverage through an Ubuntu Pro subscription.`,
    },
  } satisfies Record<string, LifecycleTerms>,
  zipRoot: {
    heading: 'Is this folder part of your repository?',
    question: (root: string) =>
      `Every file in this ZIP is inside one folder, “${root}/”. GitHub’s Download ZIP adds a folder like this, but it can also be a real folder of your repository. Choose how to read the paths.`,
    strip: 'GitHub download folder: remove it',
    keep: 'Part of my repository: keep it',
  },
  source: {
    github: (repo: string, sha: string, files: number) =>
      `github.com/${repo} at commit ${sha}, ${enPlural(files, 'file', 'files')} read`,
    zip: (name: string) => `ZIP archive ${name}`,
    folder: (name: string) => `Folder ${name}`,
    demo: (name: string, date: string) => `Demo edition: ${name}. Lifecycle data recorded on ${date}.`,
  },
  errors: {
    invalidUrl: 'That is not a public GitHub repository URL. Use https://github.com/owner/repo.',
    unexpected: 'Something went wrong while printing the edition. Try again.',
    rateLimitedUntil: (when: string) => `GitHub’s hourly limit for anonymous requests is used up. Try again after ${when}.`,
    archive: {
      'invalid-zip': 'That file is not a valid ZIP archive.',
      'unsafe-path': 'The archive contains an unsafe file path, so it was not read.',
      'archive-too-large': 'The archive, or a file in it, is larger than allowed (50 MB per archive, or larger than GitHub listed).',
      'too-many-entries': 'The repository has too many files to read here.',
      'uncompressed-too-large': 'The repository expands to more than the 100 MB limit.',
      'tree-truncated': 'GitHub returned an incomplete file list for this repository, so it cannot be read reliably here. Download it as a ZIP instead.',
      'invalid-response': 'GitHub returned an unexpected answer.',
      'not-found': 'Repository or branch not found. Only public repositories can be read.',
      'rate-limited': 'GitHub’s hourly limit for anonymous requests is used up. Try again later.',
      'http-error': 'GitHub could not answer right now. Try again later.',
      network: 'Could not reach GitHub. Check the connection.',
      timeout: 'GitHub took too long to answer.',
    } satisfies Record<ArchiveErrorCode, string>,
  },
  footer: {
    sources: 'Dates come only from endoflife.date and official provider calendars. Missing data is shown as unknown, never guessed.',
    privacy: 'No account, no tracking. Local files never leave this browser.',
    made: 'Made for Kiroween 2026.',
  },
};

export type Messages = typeof en;

const es: Messages = {
  skipLink: 'Saltar a las esquelas',
  title: 'Obituario',
  tagline: 'Un periódico a la luz de las velas con premoniciones para tus dependencias',
  edition: (date: string) => `Edición vespertina · ${date}`,
  languageLabel: 'Idioma',
  languageNames: { en: 'English', es: 'Español' },
  form: {
    heading: 'Trae un repositorio a la imprenta',
    githubLabel: 'Repositorio público de GitHub',
    githubPlaceholder: 'https://github.com/propietario/repositorio',
    githubHint: 'Solo repositorios públicos. Los archivos se leen de GitHub en un único commit fijo, sin ningún token.',
    githubSubmit: 'Imprimir edición',
    localHeading: 'O leer desde este equipo',
    zipLabel: 'Archivo ZIP',
    folderLabel: 'Carpeta',
    localHint: 'Se lee dentro de este navegador. No se sube nada.',
    demo: 'Leer la edición de demostración',
    demoHint: 'Funciona sin conexión, con datos de ciclo de vida registrados de endoflife.date.',
  },
  phase: {
    fetching: 'Obteniendo el repositorio de GitHub…',
    reading: 'Leyendo los archivos…',
    consulting: 'Consultando endoflife.date y los calendarios de los proveedores…',
  },
  status: {
    dead: 'Fallecido',
    critical: 'Crítico',
    endangered: 'En peligro',
    alive: 'Vivo',
    unknown: 'Desconocido',
  },
  ecosystem: {
    nodejs: 'Entorno Node.js',
    python: 'Entorno Python',
    go: 'Herramientas de Go',
    ruby: 'Entorno Ruby',
    dotnet: 'Entorno .NET',
    docker: 'Imagen base de contenedor',
    'github-actions': 'GitHub Actions',
    'aws-lambda': 'Entorno de AWS Lambda',
    'ai-model': 'Modelo de IA',
    php: 'Entorno PHP',
    database: 'Servidor de base de datos',
    npm: 'Paquete npm',
  },
  evidence: {
    version: 'Versión declarada',
    requirement: 'Requisito de versión',
    platform: 'Plataforma objetivo de Composer',
    documented: 'Requisito documentado',
    lockfile: 'Versión resuelta en el lockfile',
  },
  requirements: {
    heading: 'Requisitos registrados',
    intro: 'Cada uno indica un mínimo o un rango, no la versión instalada, así que no se calcula un fin de vida para él.',
    count: (n: number) => (n === 1 ? '1 requisito registrado' : `${n} requisitos registrados`),
    orLater: (version: string) => `${version} o posterior`,
    asWritten: 'Tal como está escrito',
    notInterpreted: 'Sin interpretar: el texto se muestra tal como está escrito y no se evalúa ningún fin de vida.',
  },
  verdict: {
    noEndOfSupport: 'Análisis completo. Ninguna versión revisada ha pasado su fin de vida ni lo alcanza en el próximo año.',
    noEndOfSupportKnown: 'Análisis completo. Ninguna versión con datos de ciclo de vida ha pasado su fin de vida ni lo alcanza en el próximo año.',
    unconfirmedTitle: 'No se pudo confirmar el estado de soporte',
    unconfirmedBody: 'No se encontraron datos de ciclo de vida para ninguna versión revisada, así que ninguna se informa como soportada ni como fuera de soporte. Consulta estas versiones con sus responsables.',
    unconfirmedSome: (n: number) =>
      n === 1
        ? 'No se pudo confirmar el estado de soporte de 1 versión: no se encontraron datos de ciclo de vida. Está marcada como Desconocido.'
        : `No se pudo confirmar el estado de soporte de ${n} versiones: no se encontraron datos de ciclo de vida. Están marcadas como Desconocido.`,
    requirementsOnlyTitle: 'Solo encontramos requisitos de versión',
    requirementsOnlyBody: 'Los archivos analizados indican un mínimo o un rango, no la versión que se ejecuta, así que no hay un fin de vida que contar. Fija una versión, por ejemplo en .php-version, .tool-versions o config.platform de composer.json, para obtener una cuenta atrás.',
  },
  results: {
    heading: 'Esquelas',
    examined: (n: number) => `${esPlural(n, 'declaración examinada', 'declaraciones examinadas')}`,
    empty: 'No encontramos versiones que Obituario pueda evaluar en los archivos analizados.',
    emptyHint: 'Obituario lee declaraciones de versión como .nvmrc, .python-version, .php-version y .tool-versions, el campo engines de package.json, las dependencias directas resueltas en package-lock.json, composer.json, Dockerfiles, archivos Compose, flujos de GitHub Actions, plantillas de AWS Lambda e identificadores de modelos de IA, además de requisitos de PHP, MySQL y MariaDB indicados como tales en un README. Un proyecto sin ellas no tiene nada que contar.',
    again: 'Leer otro repositorio',
    leadKicker: 'Próximo fin de vida',
    summaryLabel: 'Esquelas por estado',
  },
  countdown: {
    diedAgo: (n: number) => `Falleció hace ${esPlural(n, 'día', 'días')}`,
    today: 'Llega al fin de su vida hoy',
    remain: (n: number) => (n === 1 ? 'Queda 1 día' : `Quedan ${n} días`),
    deadUndated: 'Fin de vida confirmado; fecha no registrada',
    noEolPlanned: 'Sin fin de vida anunciado',
    noData: 'Sin datos de ciclo de vida',
  },
  finding: {
    eol: 'Fin de vida',
    supportUntil: 'Soporte activo hasta',
    supportEnded: 'El soporte activo terminó',
    extendedUntil: 'Soporte extendido hasta',
    declaredAt: 'Declarado en',
    source: 'Fuente',
    plan: 'Leer el plan de migración',
    planFor: (name: string, kind: string) => `Leer el plan de migración de ${name}, ${kind}`,
  },
  dialog: {
    title: (name: string) => `Plan de migración: ${name}`,
    note: 'Requisitos en notación EARS, redactados en inglés.',
    copy: 'Copiar como Markdown',
    copied: 'Copiado al portapapeles',
    copyFailed: 'No se pudo copiar; selecciona el texto',
    download: 'Descargar Markdown',
    downloaded: (file: string) => `Descargado como ${file}`,
    downloadFailed: 'No se pudo descargar; usa Copiar como Markdown',
    close: 'Cerrar',
  },
  policy: {
    tier: {
      regular: 'Con soporte: parches regulares',
      important: 'Con soporte: correcciones importantes y parches de seguridad',
      security: 'Con soporte: solo parches de seguridad',
      unsupported: 'Ya no tiene soporte',
    },
    line: 'Línea de versiones',
    basis: (publisher: string, line: string) =>
      `Clasificado según la política de versiones con soporte de ${publisher} para la línea ${line}, a partir de las versiones publicadas de ${publisher}. ${publisher} no publica fechas de fin de vida, así que no hay cuenta atrás.`,
  },
  unconfirmed: {
    heading: 'Soporte sin confirmar',
    intro: (n: number) =>
      n === 1
        ? 'No hay datos fiables de ciclo de vida para este paquete, así que su soporte no está confirmado. No se cuenta arriba.'
        : 'No hay datos fiables de ciclo de vida para estos paquetes, así que su soporte no está confirmado. No se cuentan arriba.',
    nodeUnknown: 'Entorno Node.js: la versión instalada es desconocida. Ningún archivo analizado indica con qué versión de Node.js se ejecuta este proyecto.',
    disclosed: (n: number) =>
      n === 1
        ? 'El soporte de 1 paquete npm no está confirmado: no hay datos fiables de ciclo de vida.'
        : `El soporte de ${n} paquetes npm no está confirmado: no hay datos fiables de ciclo de vida.`,
  },
  intro: {
    eyebrow: 'La imprenta de las premoniciones',
    copy: 'Hay historias que aún no terminan.',
    enter: 'Entrar a la imprenta',
  },
  press: {
    idleTitle: 'La imprenta está entintada y espera',
    idleBody: 'Dale un repositorio público de GitHub, un ZIP o una carpeta, o imprime la edición de demostración. Cada esquela da su cuenta atrás, el archivo y la línea exactos, su fuente y un plan de migración.',
  },
  lifecycleTerms: {
    ubuntu: {
      eol: 'Fin del mantenimiento de seguridad estándar',
      eolEnded: 'El mantenimiento de seguridad estándar terminó',
      supportUntil: 'Actualizaciones de hardware y mantenimiento hasta',
      supportEnded: 'Las actualizaciones de hardware y mantenimiento terminaron',
      extendedUntil: 'Mantenimiento de seguridad ampliado (Ubuntu Pro) hasta',
      basis: (host: string) => `La cuenta atrás llega al fin del mantenimiento de seguridad estándar, según ${host}. El mantenimiento de seguridad ampliado es una cobertura aparte con una suscripción a Ubuntu Pro.`,
    },
  },
  zipRoot: {
    heading: '¿Esta carpeta es parte de tu repositorio?',
    question: (root: string) =>
      `Todos los archivos de este ZIP están dentro de una carpeta, «${root}/». La descarga ZIP de GitHub añade una carpeta así, pero también puede ser una carpeta real de tu repositorio. Elige cómo leer las rutas.`,
    strip: 'Carpeta de descarga de GitHub: quitarla',
    keep: 'Parte de mi repositorio: conservarla',
  },
  source: {
    github: (repo: string, sha: string, files: number) =>
      `github.com/${repo} en el commit ${sha}, ${esPlural(files, 'archivo leído', 'archivos leídos')}`,
    zip: (name: string) => `Archivo ZIP ${name}`,
    folder: (name: string) => `Carpeta ${name}`,
    demo: (name: string, date: string) => `Edición de demostración: ${name}. Datos de ciclo de vida registrados el ${date}.`,
  },
  errors: {
    invalidUrl: 'Esa no es la URL de un repositorio público de GitHub. Usa https://github.com/propietario/repositorio.',
    unexpected: 'Algo salió mal al imprimir la edición. Inténtalo de nuevo.',
    rateLimitedUntil: (when: string) => `Se agotó el límite horario de GitHub para solicitudes anónimas. Inténtalo después de ${when}.`,
    archive: {
      'invalid-zip': 'Ese archivo no es un ZIP válido.',
      'unsafe-path': 'El archivo contiene una ruta insegura, así que no se leyó.',
      'archive-too-large': 'El archivo, o uno de sus ficheros, supera lo permitido (50 MB por archivo, o más de lo que indicó GitHub).',
      'too-many-entries': 'El repositorio tiene demasiados archivos para leerlo aquí.',
      'uncompressed-too-large': 'El repositorio ocupa más del límite de 100 MB al descomprimirse.',
      'tree-truncated': 'GitHub devolvió una lista de archivos incompleta para este repositorio, así que no se puede leer de forma fiable aquí. Descárgalo como ZIP.',
      'invalid-response': 'GitHub devolvió una respuesta inesperada.',
      'not-found': 'No se encontró el repositorio o la rama. Solo se pueden leer repositorios públicos.',
      'rate-limited': 'Se agotó el límite horario de GitHub para solicitudes anónimas. Inténtalo más tarde.',
      'http-error': 'GitHub no pudo responder ahora. Inténtalo más tarde.',
      network: 'No se pudo conectar con GitHub. Revisa la conexión.',
      timeout: 'GitHub tardó demasiado en responder.',
    },
  },
  footer: {
    sources: 'Las fechas provienen solo de endoflife.date y de los calendarios oficiales de los proveedores. Los datos que faltan se muestran como desconocidos, nunca se suponen.',
    privacy: 'Sin cuenta y sin rastreo. Los archivos locales nunca salen de este navegador.',
    made: 'Hecho para Kiroween 2026.',
  },
};

export const MESSAGES: Readonly<Record<Locale, Messages>> = { en, es };
