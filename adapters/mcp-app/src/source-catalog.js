export const SOURCE_LABELS = {
  antigravity: 'Antigravity',
  'antigravity-cli': 'Antigravity CLI',
  dsh: 'DeepSeek Harness',
  muse: 'Muse Harness',
  workbuddy: 'WorkBuddy 国内版 / China',
  'workbuddy-ai': 'WorkBuddy 国际版 / International',
  all: '全部汇总 / All',
};

export const WORKBUDDY_SOURCES = ['workbuddy', 'workbuddy-ai'];
export const ANTIGRAVITY_SOURCES = ['antigravity', 'antigravity-cli'];

export function sourcesForHost(host) {
  return WORKBUDDY_SOURCES.includes(host) ? [...WORKBUDDY_SOURCES, 'all'] : Object.keys(SOURCE_LABELS);
}
