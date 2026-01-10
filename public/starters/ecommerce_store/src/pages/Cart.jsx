import React from 'react';

const Cart = () => {
    // Dummy cart items
    const cartItems = [
        { id: 1, name: "Minimalist Leather Backpack", price: 120, quantity: 1, image_url: "https://placehold.co/600x400" },
        { id: 4, name: "Organic Cotton T-Shirt", price: 35, quantity: 2, image_url: "https://placehold.co/600x400" },
    ];

    const subtotal = cartItems.reduce((acc, item) => acc + (item.price * item.quantity), 0);
    const shipping = 10;
    const total = subtotal + shipping;

    return (
        <div className="container" style={{ padding: 'var(--space-8) 0' }}>
            <h1 style={{ marginBottom: 'var(--space-6)' }}>Your Cart</h1>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 'var(--space-8)' }}>
                {/* Cart Items List */}
                <div>
                    {cartItems.map(item => (
                        <div key={item.id} style={{
                            display: 'flex',
                            gap: 'var(--space-4)',
                            borderBottom: '1px solid var(--border-primary)',
                            paddingBottom: 'var(--space-4)',
                            marginBottom: 'var(--space-4)'
                        }}>
                            <img
                                src={item.image_url}
                                alt={item.name}
                                style={{ width: '100px', height: '100px', objectFit: 'cover', borderRadius: '8px', backgroundColor: 'var(--bg-secondary)' }}
                            />
                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                                <div>
                                    <h3 style={{ fontSize: '18px' }}>{item.name}</h3>
                                    <p className="text-secondary">${item.price}</p>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                                        <button className="btn btn-secondary" style={{ padding: '4px 8px' }}>-</button>
                                        <span>{item.quantity}</span>
                                        <button className="btn btn-secondary" style={{ padding: '4px 8px' }}>+</button>
                                    </div>
                                    <button style={{ color: 'var(--danger)', fontSize: '14px', background: 'none' }}>Remove</button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>

                {/* Order Summary */}
                <div style={{
                    backgroundColor: 'var(--bg-secondary)',
                    padding: 'var(--space-6)',
                    borderRadius: '12px',
                    height: 'fit-content'
                }}>
                    <h3 style={{ marginBottom: 'var(--space-4)' }}>Order Summary</h3>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--space-2)' }}>
                        <span className="text-secondary">Subtotal</span>
                        <span>${subtotal}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--space-4)' }}>
                        <span className="text-secondary">Shipping</span>
                        <span>${shipping}</span>
                    </div>
                    <div style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        marginBottom: 'var(--space-6)',
                        paddingTop: 'var(--space-4)',
                        borderTop: '1px solid var(--border-primary)',
                        fontWeight: '600',
                        fontSize: '18px'
                    }}>
                        <span>Total</span>
                        <span>${total}</span>
                    </div>
                    <button className="btn btn-primary" style={{ width: '100%' }}>Checkout</button>
                </div>
            </div>
        </div>
    );
};

export default Cart;
