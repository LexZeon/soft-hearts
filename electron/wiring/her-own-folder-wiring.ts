// 主动's wiring, I-247 step 1 (electron/initiative/her-folder/own.ts): what a folder of her own reads from the rest of the app. Kept apart from
// initiative-together-wiring.ts so the place it is made in stays one line there. The folder's place comes only from the system (Electron's
// desktop path, then documents) or the native folder dialog; its name only from the active card's display name. No module-level side effects.
import type { BrowserWindow, Dialog, Shell } from 'electron';
import { baseCardName, cardLanguageOf } from '../../shared/cards';
import { momentDayKey } from '../../shared/behaviors/moments/recognise';
import { t } from '../../shared/foundation/ui-language';
import { herOwnFolderLateNight } from '../../shared/initiative/her-own-folder';
import type { HerOwnFolderPorts } from '../initiative/her-folder/host';
import type { InitiativeNeeds } from './initiative-wiring';
import { unbound } from './unbound-wiring';

const localMinute = (wallMs: number): number => { const d = new Date(wallMs); return d.getHours() * 60 + d.getMinutes(); };

/** Electron's pieces this needs (passed in, so the file has no Electron import of its own to run). */
export interface HerOwnFolderElectron {
  app: { getPath(name: 'desktop' | 'documents'): string };
  dialog: Pick<Dialog, 'showOpenDialog'>;
  shell: Pick<Shell, 'openPath'>;
}

export function herOwnFolderPorts(needs: () => InitiativeNeeds, electron: HerOwnFolderElectron): HerOwnFolderPorts {
  const path = (name: 'desktop' | 'documents') => { try { const value = electron.app.getPath(name); return value || null; } catch { return null; } };
  const live = (win: BrowserWindow | null | undefined) => win && !win.isDestroyed() ? win : null;
  return {
    characterName: () => baseCardName(needs().characterCards.getActive().name),
    language: () => cardLanguageOf(needs().characterCards.getActive()) === 'en' ? 'en' : 'zh-CN',
    desktop: () => path('desktop'),
    documents: () => path('documents'),
    pickParent: async defaultPath => {
      const owner = live(needs().pet) ?? live(needs().controls); // no-pet-ok: needs.pet is the existing field name of InitiativeNeeds (the companion window)
      const options = { title: t('选择放她的文件夹的地方'), defaultPath, properties: ['openDirectory' as const, 'createDirectory' as const] };
      const picked = owner ? await electron.dialog.showOpenDialog(owner, options) : await electron.dialog.showOpenDialog(options);
      return picked.canceled ? null : picked.filePaths[0] ?? null;
    },
    openPath: folder => electron.shell.openPath(folder),
    owner: () => live(needs().pet)?.webContents.id ?? null, // no-pet-ok: needs.pet, the existing field name (her lines go to the companion window)
    days: id => {
      const relationship = needs().companion?.relationship;
      const view = relationship?.view(id);
      if (!view) { void relationship?.ensure(id); return null; } // an older character whose numbers were not read yet: read now, asked next time
      return view.effectiveDays;
    },
    userState: id => needs().companion?.userState.current(id)?.state ?? null,
    upset: id => !!needs().companion?.mood.liveOf(id)?.snapshot?.hurt, // I-307: hurt feelings (I-263) come first
    unbound: () => !!unbound && unbound.state !== 'normal',
    dayKey: now => momentDayKey(now, localMinute(now)),
    night: now => herOwnFolderLateNight(localMinute(now)), // 23:00 to 06:00: the evening is not night here
  };
}
