import React from 'react';
import { X, Minus, Plus, Trash2 } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { formatCurrency } from '../utils/format';
import Button from './Button';

const CartDrawer = () => {
    const {
        cart,
        isCartOpen,
        setIsCartOpen,
        updateQuantity,
        removeFromCart,
        cartTotal
    } = useCart();

    if (!isCartOpen) return null;

    return (
        <>
            <div
                className={`drawer-overlay ${isCartOpen ? 'open' : ''}`}
                onClick={() => setIsCartOpen(false)}
            />
            <div className={`drawer ${isCartOpen ? 'open' : ''}`}>
                <div className="drawer-header">
                    <h2 style={{ fontSize: 'var(--text-xl)', fontWeight: 600 }}>Your Cart</h2>
                    <button className="btn-icon" onClick={() => setIsCartOpen(false)}>
                        <X size={24} />
                    </button>
                </div>

                <div className="drawer-body">
                    {cart.length === 0 ? (
                        <div style={{ textAlign: 'center', marginTop: 'var(--spacing-2xl)', color: 'var(--color-text-secondary)' }}>
                            <p>Your cart is empty.</p>
                            <Button
                                variant="secondary"
                                onClick={() => setIsCartOpen(false)}
                                style={{ marginTop: 'var(--spacing-md)' }}
                            >
                                Continue Shopping
                            </Button>
                        </div>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-lg)' }}>
                            {cart.map(item => (
                                <div key={item.id} style={{ display: 'flex', gap: 'var(--spacing-md)' }}>
                                    <img
                                        src={item.image_url}
                                        alt={item.title}
                                        style={{
                                            width: '80px',
                                            height: '80px',
                                            objectFit: 'cover',
                                            borderRadius: 'var(--radius-md)',
                                            backgroundColor: 'var(--color-bg-secondary)'
                                        }}
                                    />
                                    <div style={{ flex: 1 }}>
                                        <div className="flex-between">
                                            <h4 style={{ fontWeight: 500, fontSize: 'var(--text-sm)' }}>{item.title}</h4>
                                            <button
                                                className="btn-icon"
                                                style={{ padding: '4px' }}
                                                onClick={() => removeFromCart(item.id)}
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                        <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
                                            {formatCurrency(item.price)}
                                        </p>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-sm)', marginTop: 'var(--spacing-sm)' }}>
                                            <button
                                                className="btn-icon"
                                                style={{ padding: '2px', border: '1px solid var(--color-border)' }}
                                                onClick={() => updateQuantity(item.id, -1)}
                                            >
                                                <Minus size={12} />
                                            </button>
                                            <span style={{ fontSize: 'var(--text-sm)', width: '20px', textAlign: 'center' }}>{item.quantity}</span>
                                            <button
                                                className="btn-icon"
                                                style={{ padding: '2px', border: '1px solid var(--color-border)' }}
                                                onClick={() => updateQuantity(item.id, 1)}
                                            >
                                                <Plus size={12} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {cart.length > 0 && (
                    <div className="drawer-footer">
                        <div className="flex-between" style={{ marginBottom: 'var(--spacing-md)' }}>
                            <span style={{ fontWeight: 500 }}>Subtotal</span>
                            <span style={{ fontWeight: 600, fontSize: 'var(--text-lg)' }}>{formatCurrency(cartTotal)}</span>
                        </div>
                        <Button style={{ width: '100%', justifyContent: 'center' }}>
                            Checkout
                        </Button>
                        <p style={{
                            marginTop: 'var(--spacing-sm)',
                            textAlign: 'center',
                            fontSize: 'var(--text-xs)',
                            color: 'var(--color-text-secondary)'
                        }}>
                            Shipping and taxes calculated at checkout.
                        </p>
                    </div>
                )}
            </div>
        </>
    );
};

export default CartDrawer;
