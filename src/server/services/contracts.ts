import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { customerKey, isDropOff, type Contract } from '../../shared/pricing.js';
import type { Orm } from '../db/orm.js';
import { contractPrices, contracts, services } from '../db/schema.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';

export type ContractInput = Omit<Contract, 'id'>;

/** Current contracts by name, each with its drop-off prices. */
export function listContracts(orm: Orm): Contract[] {
  const prices = orm.select().from(contractPrices).orderBy(asc(contractPrices.serviceId)).all();
  return orm
    .select({ id: contracts.id, customerName: contracts.customerName })
    .from(contracts)
    .where(isNull(contracts.deletedAt))
    .orderBy(asc(contracts.customerName))
    .all()
    .map((c) => ({
      ...c,
      prices: prices
        .filter((p) => p.contractId === c.id)
        .map(({ serviceId, priceCentavos }) => ({ serviceId, priceCentavos })),
    }));
}

function getContract(orm: Orm, id: number): Contract {
  const c = listContracts(orm).find((x) => x.id === id);
  if (!c) throw new AppError('CONTRACT_NOT_FOUND', 404, 'Contract not found.');
  return c;
}

function assertValid(orm: Orm, input: ContractInput, exceptId?: number) {
  const key = customerKey(input.customerName);
  if (listContracts(orm).some((c) => c.id !== exceptId && customerKey(c.customerName) === key))
    throw new AppError('CONTRACT_NAME_TAKEN', 409, 'That customer already has a contract.');
  const ids = input.prices.map((p) => p.serviceId);
  const found = orm.select().from(services).where(inArray(services.id, ids)).all();
  for (const id of ids) {
    const s = found.find((f) => f.id === id);
    if (!s) throw new AppError('SERVICE_NOT_FOUND', 404, 'Service not found.', [{ serviceId: id }]);
    if (!isDropOff(s.name))
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Contract prices are for drop-off services only.',
        [{ serviceId: id }],
      );
  }
}

const savePrices = (orm: Orm, contractId: number, prices: Contract['prices']) => {
  orm.delete(contractPrices).where(eq(contractPrices.contractId, contractId)).run();
  orm
    .insert(contractPrices)
    .values(prices.map((p) => ({ contractId, ...p })))
    .run();
};

// shortcut: audit_log.entity_type CHECK has no 'contract'; logged as 'settings' with action
// contract.*. Rebuild that table if contract history ever needs its own type.
export function createContract(orm: Orm, actorId: number, input: ContractInput) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    assertValid(t, input);
    const now = new Date().toISOString();
    const { id } = t
      .insert(contracts)
      .values({ customerName: input.customerName, createdAt: now, updatedAt: now })
      .returning()
      .get();
    savePrices(t, id, input.prices);
    writeAudit(t, actorId, 'contract.created', 'settings', id, input);
    return getContract(t, id);
  });
}

/** Replaces the name and every price. Orders keep their own price snapshot. */
export function updateContract(orm: Orm, actorId: number, id: number, input: ContractInput) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getContract(t, id);
    assertValid(t, input, id);
    t.update(contracts)
      .set({ customerName: input.customerName, updatedAt: new Date().toISOString() })
      .where(eq(contracts.id, id))
      .run();
    savePrices(t, id, input.prices);
    writeAudit(t, actorId, 'contract.updated', 'settings', id, { old: before, new: input });
    return getContract(t, id);
  });
}

/** Soft delete: later orders use shop prices again; past orders are untouched. */
export function deleteContract(orm: Orm, actorId: number, id: number) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    getContract(t, id);
    const now = new Date().toISOString();
    t.update(contracts)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(contracts.id, id), isNull(contracts.deletedAt)))
      .run();
    writeAudit(t, actorId, 'contract.deleted', 'settings', id);
    return { id };
  });
}
