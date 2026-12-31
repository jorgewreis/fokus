/**
 * Ícones do Fokus Icons (conjunto Lucide, licença ISC, distribuído no `fokus-styles`). Só os nomes listados aqui entram
 * no pacote: cada um é importado do seu próprio módulo, então o resto dos 1.994 ícones fica fora do bundle.
 *
 * O traço usa `currentColor`; o tom (`tone`) liga a cor a um token do Law, e o estado nunca depende só da cor: cada estado
 * tem um desenho próprio. Decorativo por padrão: o nome acessível fica no controle ou no texto ao lado.
 */
import calendarSvg from 'fokus-styles/icons/calendar.js';
import calendarClockSvg from 'fokus-styles/icons/calendar-clock.js';
import calendarXSvg from 'fokus-styles/icons/calendar-x.js';
import calendarX2Svg from 'fokus-styles/icons/calendar-x-2.js';
import calendarCheckSvg from 'fokus-styles/icons/calendar-check.js';
import calendarOffSvg from 'fokus-styles/icons/calendar-off.js';
import calendarMinusSvg from 'fokus-styles/icons/calendar-minus.js';
import circleDashedSvg from 'fokus-styles/icons/circle-dashed.js';
import circleDotSvg from 'fokus-styles/icons/circle-dot.js';
import circlePauseSvg from 'fokus-styles/icons/circle-pause.js';
import circleCheckSvg from 'fokus-styles/icons/circle-check.js';
import signatureSvg from 'fokus-styles/icons/signature.js';
import triangleAlertSvg from 'fokus-styles/icons/triangle-alert.js';
import userCheckSvg from 'fokus-styles/icons/user-check.js';
import arrowRightSvg from 'fokus-styles/icons/arrow-right.js';
import arrowLeftSvg from 'fokus-styles/icons/arrow-left.js';
import trendingUpSvg from 'fokus-styles/icons/trending-up.js';
import trendingDownSvg from 'fokus-styles/icons/trending-down.js';
import xSvg from 'fokus-styles/icons/x.js';
import squareXSvg from 'fokus-styles/icons/square-x.js';
import squarePlusSvg from 'fokus-styles/icons/square-plus.js';
import externalLinkSvg from 'fokus-styles/icons/external-link.js';
import ellipsisSvg from 'fokus-styles/icons/ellipsis.js';
import chevronDownSvg from 'fokus-styles/icons/chevron-down.js';
import arrowUpSvg from 'fokus-styles/icons/arrow-up.js';
import arrowDownSvg from 'fokus-styles/icons/arrow-down.js';
import searchSvg from 'fokus-styles/icons/search.js';
import pencilSvg from 'fokus-styles/icons/pencil.js';
import infoSvg from 'fokus-styles/icons/info.js';
import circleAlertSvg from 'fokus-styles/icons/circle-alert.js';
import circleHelpSvg from 'fokus-styles/icons/circle-help.js';
import menuSvg from 'fokus-styles/icons/menu.js';
import lockSvg from 'fokus-styles/icons/lock.js';
import archiveSvg from 'fokus-styles/icons/archive.js';
import folderSvg from 'fokus-styles/icons/folder.js';
import usersSvg from 'fokus-styles/icons/users.js';
import settingsSvg from 'fokus-styles/icons/settings.js';
import historySvg from 'fokus-styles/icons/history.js';
import layersSvg from 'fokus-styles/icons/layers.js';
import layoutGridSvg from 'fokus-styles/icons/layout-grid.js';
import folderOpenSvg from 'fokus-styles/icons/folder-open.js';
import bellSvg from 'fokus-styles/icons/bell.js';
import logOutSvg from 'fokus-styles/icons/log-out.js';
import networkSvg from 'fokus-styles/icons/network.js';
import filePenSvg from 'fokus-styles/icons/file-pen.js';
import calendarDaysSvg from 'fokus-styles/icons/calendar-days.js';
import panelLeftCloseSvg from 'fokus-styles/icons/panel-left-close.js';
import panelLeftOpenSvg from 'fokus-styles/icons/panel-left-open.js';
import moonSvg from 'fokus-styles/icons/moon.js';
import sunSvg from 'fokus-styles/icons/sun.js';
import lightbulbSvg from 'fokus-styles/icons/lightbulb.js';
import thumbsUpSvg from 'fokus-styles/icons/thumbs-up.js';

const SVG = {
  'calendar': calendarSvg,
  'calendar-clock': calendarClockSvg,
  'calendar-x': calendarXSvg,
  'calendar-x-2': calendarX2Svg,
  'calendar-check': calendarCheckSvg,
  'calendar-off': calendarOffSvg,
  'calendar-minus': calendarMinusSvg,
  'circle-dashed': circleDashedSvg,
  'circle-dot': circleDotSvg,
  'circle-pause': circlePauseSvg,
  'circle-check': circleCheckSvg,
  'signature': signatureSvg,
  'triangle-alert': triangleAlertSvg,
  'user-check': userCheckSvg,
  'arrow-right': arrowRightSvg,
  'arrow-left': arrowLeftSvg,
  'trending-up': trendingUpSvg,
  'trending-down': trendingDownSvg,
  'x': xSvg,
  'square-x': squareXSvg,
  'square-plus': squarePlusSvg,
  'ellipsis': ellipsisSvg,
  'external-link': externalLinkSvg,
  'chevron-down': chevronDownSvg,
  'arrow-up': arrowUpSvg,
  'arrow-down': arrowDownSvg,
  'search': searchSvg,
  'pencil': pencilSvg,
  'info': infoSvg,
  'circle-alert': circleAlertSvg,
  'circle-help': circleHelpSvg,
  menu: menuSvg,
  'lock': lockSvg,
  'archive': archiveSvg,
  'folder': folderSvg,
  'users': usersSvg,
  'settings': settingsSvg,
  'history': historySvg,
  'layers': layersSvg,
  'layout-grid': layoutGridSvg,
  'folder-open': folderOpenSvg,
  'bell': bellSvg,
  'log-out': logOutSvg,
  'network': networkSvg,
  'file-pen': filePenSvg,
  'calendar-days': calendarDaysSvg,
  'panel-left-close': panelLeftCloseSvg,
  'panel-left-open': panelLeftOpenSvg,
  'moon': moonSvg,
  'sun': sunSvg,
  'lightbulb': lightbulbSvg,
  'thumbs-up': thumbsUpSvg,
} as const;

export type IconName = keyof typeof SVG;
export type IconTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

/** O miolo de cada SVG (sem a tag <svg>), calculado uma vez: o componente desenha a própria <svg> com os atributos do Lucide. */
const INNER = Object.fromEntries(Object.entries(SVG).map(([name, svg]) => [name, svg.replace(/^<svg[^>]*>|<\/svg>$/g, '')])) as Record<IconName, string>;

export const iconNames = Object.keys(SVG) as IconName[];

export function Icon({ name, size = 14, tone, rotate = 0, strong, className }: {
  name: IconName; size?: number; tone?: IconTone; rotate?: number; strong?: boolean; className?: string;
}) {
  return (
    <svg
      className={`law-icon${className ? ` ${className}` : ''}`}
      data-icon={name}
      data-tone={tone}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strong ? 2.75 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={rotate ? { transform: `rotate(${rotate}deg)` } : undefined}
      // Marcação fixa do pacote de ícones, empacotada no build; nada vem do usuário ou da API.
      dangerouslySetInnerHTML={{ __html: INNER[name] }}
    />
  );
}
