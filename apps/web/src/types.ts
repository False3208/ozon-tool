export interface Variant {
  supplierStock?: number;
  image?: string;
  sku: string;
  name: string;
  cost: number;
  stock: number;
  price?: number;
  barcode?: string;
  title?: string;
  attributes?: Attribute[];
}
export interface Product {
  deletedAt?: string;
  detailImages?: string[];
  sourceAttributes?: { name: string; value: string }[];
  packaging?: {
    length: number;
    width: number;
    height: number;
    weight: number;
    dimensionUnit: string;
    weightUnit: string;
  } | null;
  id: string;
  source: string;
  sourceKey: string;
  title: string;
  description: string;
  url: string;
  images: string[];
  variants: Variant[];
  warnings: string[];
  updated_at: string;
}
export interface AttributeValue {
  value?: string;
  dictionary_value_id?: number;
}
export interface Attribute {
  id: number;
  complex_id?: number;
  values: AttributeValue[];
}
export interface Draft {
  mergeGroup?: string;
  localizedContent?: Record<string,{title:string;description:string;titleZh:string;descriptionZh:string;translatedTitle:string;translatedDescription:string}>;
  reviewTranslation?: {
    title: string;
    description: string;
    titleRu: string;
    descriptionRu: string;
  };
  pricingConfig?: Record<string, any>;
  id: string;
  product_id: string;
  revision: number;
  sourceTitle: string;
  title: string;
  description: string;
  storeId: string;
  platform: string;
  currency: string;
  categoryId: number;
  typeId: number;
  images: string[];
  variants: Variant[];
  attributes: Attribute[];
  weight: number;
  width: number;
  height: number;
  depth: number;
  vat: string;
  sourceReviewed: boolean;
  updated_at: string;
}
export interface Store {
  id: string;
  name: string;
  platform: string;
  mode: 'demo' | 'live';
  currency: string;
  clientId: string;
  hasKey: boolean;
  verifiedAt: string | null;
}
export interface Job {
  id: string;
  draft_id: string;
  revision: number;
  store_id: string;
  mode: string;
  status: string;
  snapshot: Draft;
  remote_id: string | null;
  result: any;
  created_at: string;
  updated_at: string;
}
export interface WorkspaceState {
  deletedDrafts: Draft[];
  deletedProducts: Product[];
  products: Product[];
  drafts: Draft[];
  stores: Store[];
  jobs: Job[];
  events: { id: number; kind: string; message: string; created_at: string }[];
}
export interface Issue {
  field: string;
  message: string;
  attributeId?: number;
  sku?: string;
}
export interface RequiredAttribute {
  id: number;
  name: string;
  description?: string;
  dictionary_id?: number;
  attribute_complex_id?: number;
  is_collection?: boolean;
  max_value_count?: number;
}
export interface Check {
  valid: boolean;
  issues: Issue[];
  revision: number;
  payload: any;
  requiredAttributes?: RequiredAttribute[];
}
