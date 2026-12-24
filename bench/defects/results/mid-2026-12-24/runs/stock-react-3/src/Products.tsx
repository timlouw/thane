import { useQuery } from '@tanstack/react-query';
import { fetchProducts, type Product } from './api.js';

export function Products({ onPick }: { onPick: (product: Product) => void }) {
  const { data, error, refetch } = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    retry: false,
    staleTime: Infinity,
    refetchOnReconnect: false,
    networkMode: 'always',
  });

  let content;
  if (data) {
    content = (
      <ul>
        {data.map((product) => (
          <li key={product.id}>
            <button type="button" data-testid="product" onClick={() => onPick(product)}>
              {product.title}
            </button>
          </li>
        ))}
      </ul>
    );
  } else if (error) {
    content = (
      <>
        <p>products error: {error.message}</p>
        <button type="button" data-testid="retry-products" onClick={() => void refetch()}>
          retry
        </button>
      </>
    );
  } else {
    content = <p>loading products</p>;
  }

  return <div data-testid="products">{content}</div>;
}
