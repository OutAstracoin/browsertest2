import { contextBridge } from 'electron';

export interface PrismQADesktopBridge {
  isElectron: boolean;
  platform: NodeJS.Platform;
  versions: {
    electron: string;
    chrome: string;
    node: string;
  };
}

const desktopBridge: PrismQADesktopBridge = {
  isElectron: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
};

contextBridge.exposeInMainWorld('prismqaDesktop', desktopBridge);
