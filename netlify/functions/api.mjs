import { transaction } from '../server/database.mjs';
import { createHandler as sharedHandler } from '../../server/api.mjs';
export const createHandler = (options = {}) => sharedHandler({ transact: transaction, ...options });
export default createHandler();
