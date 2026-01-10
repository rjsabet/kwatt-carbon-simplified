import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../utils/supabaseClient';

const ProductDetail = () => {
    const { id } = useParams();
    const [product, setProduct] = useState(null);

    useEffect(() => {
        // Dummy data fetch based on ID
        // In a real app, query Supabase: 
        // const { data } = await supabase.from('products').select('*').eq('id', id).single();

        // Simulating fetch
        const dummyProducts = [
            { id: 1, name: "Minimalist Leather Backpack", price: 120, description: "Handcrafted from premium Italian leather. Features a dedicated laptop compartment and ergonomic straps for daily comfort.", image_url: "https://placehold.co/600x400" },
            { id: 2, name: "Wireless Noise-Canceling Headphones", price: 250, description: "Immerse yourself in pure sound with active noise cancellation and 30-hour battery life. Designed for audiophiles.", image_url: "https://placehold.co/600x400" },
            { id: 3, name: "Smart Home Hub", price: 89, description: "Control your entire home with voice commands. Compatible with thousands of devices for seamless automation.", image_url: "https://placehold.co/600x400" },
            { id: 4, name: "Organic Cotton T-Shirt", price: 35, description: "Sustainably sourced and ultra-soft. The perfect staple for your capsule wardrobe.", image_url: "https://placehold.co/600x400" },
            { id: 5, name: "Ceramic Pour-Over Set", price: 45, description: "Brew coffee like a barista. Includes a ceramic dripper and glass carafe for the perfect bloom.", image_url: "https://placehold.co/600x400" },
            { id: 6, name: "Mechanical Keybord", price: 150, description: "Tactile feedback and customizable RGB lighting. Built for productivity and gaming enthusiasts.", image_url: "https://placehold.co/600x400" },
        ];

        const found = dummyProducts.find(p => p.id === parseInt(id));
        setProduct(found);
    }, [id]);

    if (!product) return <div className="container" style={{ padding: 'var(--space-8) 0' }}>Loading...</div>;

    return (
        <div className="container" style={{ padding: 'var(--space-8) 0', display: 'flex', gap: 'var(--space-8)' }}>
            <div style={{ flex: 1 }}>
                <img
                    src={product.image_url || 'https://placehold.co/600x400'}
                    alt={product.name}
                    style={{ width: '100%', borderRadius: '12px', border: '1px solid var(--border-primary)' }}
                />
            </div>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <h1 style={{ marginBottom: 'var(--space-2)' }}>{product.name}</h1>
                <p style={{ fontSize: '24px', fontWeight: '500', marginBottom: 'var(--space-4)', color: 'var(--accent-primary)' }}>
                    ${product.price}
                </p>
                <p className="text-secondary" style={{ marginBottom: 'var(--space-6)', lineHeight: '1.6' }}>
                    {product.description}
                </p>
                <button className="btn btn-primary" style={{ width: 'fit-content', padding: '12px 32px' }}>
                    Add to Cart
                </button>
            </div>
        </div>
    );
};

export default ProductDetail;
