import type { CDPSession, Page } from 'playwright-core';

import { sendCDPCommand } from './cdp';
import type { TargetInfo } from './types';

export async function tabTargetIdForPage(page: Page, session: CDPSession): Promise<string> {
  await page.bringToFront();
  const pageTargetInfo = await pageTargetInfoFor(page);
  return await matchingTabTargetId(session, page, pageTargetInfo);
}

export async function popupTargets(session: CDPSession, tabTargetIds: Set<string>): Promise<TargetInfo[]> {
  // Native popups start as "other" and Chromium may later classify them as "page".
  const { targetInfos } = await sendCDPCommand<{ targetInfos: TargetInfo[] }>(session, 'Target.getTargets', {
    filter: [{ type: 'page' }, { type: 'other' }],
  });
  const popups: TargetInfo[] = [];
  for (const target of targetInfos) {
    if (tabTargetIds.has(target.targetId))
      continue;
    // Pages in tabs, such as install-time welcome pages, belong to a browser window. Native popups and side panels do not.
    if (await session.send('Browser.getWindowForTarget', { targetId: target.targetId }).then(() => true, () => false))
      tabTargetIds.add(target.targetId);
    else
      popups.push(target);
  }
  return popups;
}

async function pageTargetInfoFor(page: Page): Promise<TargetInfo> {
  const session = await page.context().newCDPSession(page);
  try {
    const result = await sendCDPCommand<{ targetInfo: TargetInfo }>(session, 'Target.getTargetInfo');
    return result.targetInfo;
  } finally {
    await session.detach().catch(() => {});
  }
}

async function matchingTabTargetId(session: CDPSession, page: Page, pageTargetInfo: TargetInfo): Promise<string> {
  const candidates = await tabTargets(session);
  const matches = candidates.filter(target => matchesPageTarget(target, pageTargetInfo));
  if (matches.length === 1)
    return matches[0].targetId;
  if (!matches.length)
    throw new Error(`Could not find a Chrome tab target for page "${page.url()}".`);

  const activeMatches = matches.filter(target => target.embedderData?.tabActive === true);
  if (activeMatches.length === 1)
    return activeMatches[0].targetId;
  throw new Error(`Could not uniquely identify the Chrome tab target for page "${page.url()}". Make sure the page URL and title are unique among open tabs.`);
}

async function tabTargets(session: CDPSession): Promise<TargetInfo[]> {
  const { targetInfos } = await sendCDPCommand<{ targetInfos: TargetInfo[] }>(session, 'Target.getTargets', {
    filter: [{ type: 'tab' }],
  });
  return targetInfos;
}

function matchesPageTarget(tabTarget: TargetInfo, pageTarget: TargetInfo): boolean {
  return tabTarget.browserContextId === pageTarget.browserContextId &&
    tabTarget.url === pageTarget.url &&
    tabTarget.title === pageTarget.title;
}
