import { createContext, useContext } from 'react';

/** İçinde bulunulan sekme ve alt bölüm şu an ekranda mı (gizli sekmeler bağlı kalır; kapalıyken geri tuşunu, kısayolları dinlemezler) */
export const TabActive = createContext(true);
export const useTabActive = () => useContext(TabActive);
