import Dexie, { type EntityTable } from 'dexie';
import { type Folder } from '../types/Folder';
import { type Sticker } from '../types/Sticker';
import { type ObjectCanvas, type PrintCanvas } from '../types/Canvas';

// Database — just the connection to IndexedDB and table definitions. No logic about how to create or manipulate data. Just "these tables exist, these are their indexes." Done.

class SnipNStickDB extends Dexie {

    folders!: EntityTable<Folder, 'id'>; // string is the type of the primary key
    stickers!: EntityTable<Sticker, 'id'>; // string is the type of the primary key
    objectCanvases!: EntityTable<ObjectCanvas, 'id'>;
    printCanvases!: EntityTable<PrintCanvas, 'id'>;

    constructor() {
        super('SnipNStickDB');   // every class that extends something needs a super() call in the constructor
        this.version(1).stores({
            folders: 'id, name, order, createdAt',
            stickers: 'id, name, folderId, order, createdAt'
        });
        // Version 2 adds the canvas tables. Existing data in version 1 is kept:
        // Dexie upgrades the database in place the next time the app opens.
        // Rule: never edit an old version's schema once it has shipped; add a new version instead.
        // Placements live inside their canvas record (embedded arrays), so they need no table.
        this.version(2).stores({
            folders: 'id, name, order, createdAt',
            stickers: 'id, name, folderId, order, createdAt',
            objectCanvases: 'id, updatedAt',
            printCanvases: 'id, updatedAt'
        });
    }

}
export const db = new SnipNStickDB()
