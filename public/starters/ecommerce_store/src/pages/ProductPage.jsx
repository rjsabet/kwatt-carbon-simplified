import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../utils/supabase';
import { PRODUCTS as MOCK_PRODUCTS } from '../utils/mockData';
import { formatCurrency } from '../utils/format';
import { useCart } from '../context/CartContext';
import Button from '../components/Button';
import { ShoppingCart, Check } from 'lucide-react';

const ProductPage = () => {
    const { id } = useParams();
    const [product, setProduct] = useState(null);
    const [loading, setLoading] = useState(true);
    const [added, setAdded] = useState(false);
    const { addToCart } = useCart();

    useEffect(() => {
        async function fetchProduct() {
            // Try finding in mock first if pure ID match (for demo speed)
            // or fetch from Supabase
            const mockFind = MOCK_PRODUCTS.find(p => p.id === parseInt(id));
            if (mockFind) {
                setProduct(mockFind);
                setLoading(false);
                return;
            }

            const { data, error } = await supabase
                .from('products')
                .select('*')
                .eq('id', id)
                .single();

            if (data) {
                setProduct(data);
            } else {
                // Fallback if not found in db (or db error)
                setProduct(mockFind);
            }
            setLoading(false);
        }
        fetchProduct();
    }, [id]);

    const handleAddToCart = () => {
        addToCart(product);
        setAdded(true);
        setTimeout(() => setAdded(false), 2000);
    };

    if (loading) return <div className="container section">Loading...</div>;
    if (!product) return <div className="container section">Product not found</div>;

    return (
        <div className="container section">
            <div className="product-detail-layout">
                <div style={{ backgroundColor: 'var(--color-bg-secondary)', borderRadius: 'var(--radius-xl)', overflow: 'hidden' }}>
                    <img
                        src={product.image_url}
                        alt={product.title}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', minHeight: '400px' }}
                    />
                </div>

                <div style={{ alignSelf: 'center' }}>
                    <div className="badge">{product.category || 'New Arrival'}</div>

                    <h1 style={{
                        fontSize: 'var(--text-3xl)',
                        fontWeight: 700,
                        marginTop: 'var(--spacing-md)',
                        marginBottom: 'var(--spacing-sm)'
                    }}>
                        {product.title}
                    </h1>

                    <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 'var(--spacing-lg)' }}>
                        {formatCurrency(product.price)}
                    </div>

                    <p style={{ lineHeight: 1.7, color: 'var(--color-text-secondary)', marginBottom: 'var(--spacing-xl)' }}>
                        {product.description}
                    </p>

                    <Button
                        onClick={handleAddToCart}
                        style={{ padding: '0.875rem 2rem', fontSize: 'var(--text-lg)' }}
                        disabled={added}
                    >
                        {added ? (
                            <>
                                <Check size={20} />
                                Added to Cart
                            </>
                        ) : (
                            <>
                                <ShoppingCart size={20} />
                                Add to Cart
                            </>
                        )}
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default ProductPage;
