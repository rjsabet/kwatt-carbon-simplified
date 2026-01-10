import React from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';

const ProductCard = ({ product }) => {
    return (
        <Link to={`/product/${product.id}`} className="card" style={{ display: 'block', height: '100%' }}>
            <div style={{ aspectRatio: '4/3', overflow: 'hidden', backgroundColor: 'var(--bg-secondary)' }}>
                <img
                    src={product.image_url || 'https://placehold.co/600x400'}
                    alt={product.name}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
            </div>
            <div style={{ padding: 'var(--space-4)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--space-2)' }}>
                    <h3 style={{ fontSize: '16px', fontWeight: '600' }}>{product.name}</h3>
                    <span style={{ fontSize: '14px', fontWeight: '500' }}>${product.price}</span>
                </div>
                <p className="text-secondary text-small" style={{
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    marginBottom: 'var(--space-4)'
                }}>
                    {product.description}
                </p>
                <button className="btn btn-secondary" style={{ width: '100%', fontSize: '13px' }}>
                    View Details
                </button>
            </div>
        </Link>
    );
};

export default ProductCard;
