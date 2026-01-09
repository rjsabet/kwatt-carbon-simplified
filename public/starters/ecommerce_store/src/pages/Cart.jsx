import React from 'react';
import { useCart } from '../context/CartContext';
import { formatCurrency } from '../utils/format';
import Button from '../components/Button';
import { Minus, Plus, Trash2, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

const Cart = () => {
    const { cart, updateQuantity, removeFromCart, cartTotal } = useCart();

    if (cart.length === 0) {
        return (
            <div className="container section" style={{ textAlign: 'center', padding: '100px 0' }}>
                <h1 style={{ fontSize: 'var(--text-2xl)', marginBottom: 'var(--spacing-md)' }}>Your cart is empty</h1>
                <Button to="/" variant="secondary">Start Shopping</Button>
            </div>
        );
    }

    return (
        <div className="container section">
            <h1 style={{ fontSize: 'var(--text-3xl)', marginBottom: 'var(--spacing-xl)' }}>Shopping Cart</h1>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 'var(--spacing-2xl)' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-lg)' }}>
                    {cart.map(item => (
                        <div key={item.id} style={{ display: 'flex', gap: 'var(--spacing-lg)', paddingBottom: 'var(--spacing-lg)', borderBottom: '1px solid var(--color-border)' }}>
                            <img
                                src={item.image_url}
                                alt={item.title}
                                style={{ width: '120px', height: '120px', objectFit: 'cover', borderRadius: 'var(--radius-lg)' }}
                            />
                            <div style={{ flex: 1 }}>
                                <div className="flex-between" style={{ alignItems: 'flex-start' }}>
                                    <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>{item.title}</h3>
                                    <span style={{ fontWeight: 600 }}>{formatCurrency(item.price * item.quantity)}</span>
                                </div>
                                <p style={{ color: 'var(--color-text-secondary)', marginBottom: 'var(--spacing-md)' }}>{item.category}</p>

                                <div className="flex-between">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-md)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-full)', padding: '4px 12px' }}>
                                        <button className="btn-icon" onClick={() => updateQuantity(item.id, -1)}><Minus size={16} /></button>
                                        <span>{item.quantity}</span>
                                        <button className="btn-icon" onClick={() => updateQuantity(item.id, 1)}><Plus size={16} /></button>
                                    </div>
                                    <button
                                        className="btn-icon"
                                        onClick={() => removeFromCart(item.id)}
                                        style={{ color: '#ef4444' }}
                                    >
                                        <Trash2 size={18} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>

                <div style={{ height: 'fit-content', padding: 'var(--spacing-xl)', backgroundColor: 'var(--color-bg-secondary)', borderRadius: 'var(--radius-xl)' }}>
                    <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 'var(--spacing-lg)' }}>Order Summary</h2>
                    <div className="flex-between" style={{ marginBottom: 'var(--spacing-sm)' }}>
                        <span style={{ color: 'var(--color-text-secondary)' }}>Subtotal</span>
                        <span>{formatCurrency(cartTotal)}</span>
                    </div>
                    <div className="flex-between" style={{ marginBottom: 'var(--spacing-lg)' }}>
                        <span style={{ color: 'var(--color-text-secondary)' }}>Shipping</span>
                        <span>Calculated at checkout</span>
                    </div>
                    <div className="flex-between" style={{ marginBottom: 'var(--spacing-xl)', paddingTop: 'var(--spacing-md)', borderTop: '1px solid var(--color-border)', fontWeight: 600, fontSize: 'var(--text-lg)' }}>
                        <span>Total</span>
                        <span>{formatCurrency(cartTotal)}</span>
                    </div>
                    <Button style={{ width: '100%', justifyContent: 'center' }}>
                        Proceed to Checkout <ArrowRight size={18} />
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default Cart;
