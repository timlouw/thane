import type { ProductListApiResponse } from '../models/endpoint.models.js';
import { GET } from './http.js';

export const getAllProducts = (signal?: AbortSignal) => {
  return GET<ProductListApiResponse>('/products', signal);
};
