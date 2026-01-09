import React from 'react';
import { Link } from 'react-router-dom';
import { formatCurrency } from '../utils/format';
import { Plus } from 'lucide-react';
import Button from './Button';

const ProductCard = ({ product }) => {
    return (
        <Link to={`/product/${product.id}`} style={{ textDecoration: 'none' }}>
            <div className="card">
                <img
                    src={product.image_url}
                    alt={product.title}
                    className="card-image"
                    loading="lazy"
                />
                <div className="card-body">
                    <div className="flex-between" style={{ alignItems: 'flex-start' }}>
                        <h3 className="card-title">{product.title}</h3>
                        <span className="card-price">{formatCurrency(product.price)}</span>
                    </div>
                    <p style={{
                        color: 'var(--color-text-secondary)',
                        fontSize: 'var(--text-sm)',
                        margin: 'var(--spacing-sm) 0 var(--spacing-md)',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden'
                    }}>
                        {product.description}
                    </p>
                    <div onClick={(e) => e.preventDefault()}>
                        {/* Prevent Link navigation when clicking button */}
                        <Button variant="secondary" style={{ width: '100%', justifyContent: 'center' }}>
                            View Details
                        </Button>
                    </div>
                </div>
            </div>
        </Link>
    );
};

export default ProductCard;
