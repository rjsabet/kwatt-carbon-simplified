import React, { useEffect, useState } from 'react';
import ProductCard from '../components/ProductCard';
import { supabase } from '../utils/supabase';
import { PRODUCTS as MOCK_PRODUCTS } from '../utils/mockData';

const Home = () => {
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        async function fetchProducts() {
            try {
                const { data, error } = await supabase
                    .from('products')
                    .select('*');

                if (error || !data || data.length === 0) {
                    // If error or no data (e.g. table not created yet), fall back to mock
                    console.log('Using mock data');
                    setProducts(MOCK_PRODUCTS);
                } else {
                    setProducts(data);
                }
            } catch (e) {
                setProducts(MOCK_PRODUCTS);
            } finally {
                setLoading(false);
            }
        }

        fetchProducts();
    }, []);

    if (loading) {
        return (
            <div className="container section">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 'var(--spacing-xl)' }}>
                    {[1, 2, 3, 4].map(i => (
                        <div key={i} style={{ height: '300px', backgroundColor: 'var(--color-bg-secondary)', borderRadius: 'var(--radius-lg)' }}></div>
                    ))}
                </div>
            </div>
        );
    }

    return (
        <div className="container section">
            <div style={{ marginBottom: 'var(--spacing-2xl)', textAlign: 'center' }}>
                <h1 style={{ fontSize: 'var(--text-3xl)', fontWeight: 700, marginBottom: 'var(--spacing-sm)' }}>
                    Latest Arrivals
                </h1>
                <p style={{ color: 'var(--color-text-secondary)' }}>
                    Discover our new collection of premium essentials.
                </p>
            </div>

            <div className="grid-products">
                {products.map(product => (
                    <ProductCard key={product.id} product={product} />
                ))}
            </div>
        </div>
    );
};

export default Home;
