import "server-only";
import { q } from "./db";

export type Opt = { value: number; label: string };

export const areaOptions = () =>
  q<Opt>("SELECT id AS value, name || COALESCE(' (' || code || ')', '') AS label FROM areas WHERE active ORDER BY name");
export const regionOptions = () => q<Opt>("SELECT id AS value, name AS label FROM regions WHERE active ORDER BY name");
export const localityOptions = () => q<Opt>("SELECT id AS value, name AS label FROM localities WHERE active ORDER BY name");
export const categoryOptions = () => q<Opt>("SELECT id AS value, name AS label FROM categories ORDER BY id");
export const packingOptions = () => q<Opt>("SELECT id AS value, name AS label FROM packings ORDER BY id");
export const accountOptions = () => q<Opt>("SELECT id AS value, code || ' ' || name AS label FROM accounts WHERE active ORDER BY code");
export const productOptions = () => q<Opt>("SELECT id AS value, name_ur AS label FROM products WHERE active ORDER BY name_ur");
export const supplierOptions = () =>
  q<Opt>("SELECT id AS value, name AS label FROM parties WHERE active AND is_supplier ORDER BY name");
