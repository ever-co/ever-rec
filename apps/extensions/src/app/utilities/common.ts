import browser from './browser';

export const webAppBaseUrl = 'https://rec.so';
export const imagesPath: string = browser.runtime.getURL('images/');
export const appDateFormat = 'MMM DD, YYYY';
export const newAppDateFormat = 'DD MMMM, YY';
export const MENU_ID_VIDEO = 'menu-id_video';
export const MENU_ID_IMAGE = 'menu-id_image';

export const waiter = (miliseconds?: number) => {
  return new Promise((resolve) => {
    setTimeout(() => resolve(true), miliseconds);
  });
};

// The extension comes back in lower case, as every caller compares it with a lower-case list
// (IMG_0001.JPG, clip.MOV). The name keeps its dots: it is sent as the title of the item.
export const splitFilename = (
  filename: string,
): { name: string; ext: string } => {
  const dot = filename.lastIndexOf('.');
  if (dot === -1) {
    return { name: filename, ext: '' };
  }
  return {
    name: filename.slice(0, dot),
    ext: filename.slice(dot + 1).toLowerCase(),
  };
};

export const sortbyDate = (firstElement: any, secondElement: any) => {
  return (
    new Date(secondElement.dbData.created).getTime() -
    new Date(firstElement.dbData.created).getTime()
  );
};

export const sortbyName = (firstElement: any, secondElement: any) => {
  return firstElement.dbData.title.localeCompare(secondElement.dbData.title);
};

export const sortFoldersbyName = (firstElement: any, secondElement: any) => {
  return firstElement.name.localeCompare(secondElement.name);
};

export const sortFoldersByDate = (firstElement: any, secondElement: any) => {
  return (
    new Date(secondElement?.created).getTime() -
    new Date(firstElement?.created).getTime()
  );
};
