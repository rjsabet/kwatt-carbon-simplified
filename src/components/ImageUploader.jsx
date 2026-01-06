import React, { useState, useCallback, useRef } from 'react';
import { Image } from 'lucide-react';
import { Modal } from './Modal';

/**
 * ImageUploader - Image upload button with drag-drop support
 *
 * Props:
 * - attachedImage: { base64, type, name, size } | null
 * - onImageAttach: (imageData) => void
 * - onImageRemove: () => void
 */
export function ImageUploader({ attachedImage, onImageAttach, onImageRemove }) {
    const [isDragging, setIsDragging] = useState(false);
    const [errorModal, setErrorModal] = useState({ isOpen: false, message: '' });
    const fileInputRef = useRef(null);

    const handleFile = useCallback((file) => {
        if (!file || !file.type.startsWith('image/')) {
            console.warn('Invalid file type:', file?.type);
            return;
        }

        // Max size 10MB
        if (file.size > 10 * 1024 * 1024) {
            setErrorModal({
                isOpen: true,
                message: 'Image size must be less than 10MB'
            });
            return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
            const base64 = e.target.result;
            onImageAttach({
                base64,
                type: file.type,
                name: file.name,
                size: file.size
            });
        };
        reader.readAsDataURL(file);
    }, [onImageAttach]);

    const handleDrop = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);

        const file = e.dataTransfer.files[0];
        handleFile(file);
    }, [handleFile]);

    const handleDragOver = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(true);
    }, []);

    const handleDragLeave = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
    }, []);

    const handleClick = useCallback(() => {
        fileInputRef.current?.click();
    }, []);

    const handleInputChange = useCallback((e) => {
        const file = e.target.files?.[0];
        if (file) {
            handleFile(file);
        }
        // Reset input so same file can be selected again
        e.target.value = '';
    }, [handleFile]);

    // Don't render button if image is already attached
    if (attachedImage) {
        return null;
    }

    return (
        <>
            <div
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                style={{ position: 'relative' }}
            >
                {/* Drag overlay */}
                {isDragging && (
                    <div style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(0, 255, 65, 0.1)',
                        border: '2px dashed var(--accent-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 1000,
                        pointerEvents: 'none'
                    }}>
                        <span style={{
                            color: 'var(--accent-primary)',
                            fontSize: '1rem',
                            fontWeight: 600,
                            background: 'var(--bg-secondary)',
                            padding: '1rem 2rem',
                            border: '1px solid var(--accent-primary)'
                        }}>
                            Drop image here
                        </span>
                    </div>
                )}

                {/* Hidden file input */}
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleInputChange}
                    style={{ display: 'none' }}
                />

                {/* Image button */}
                <button
                    onClick={handleClick}
                    style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        padding: '0.5rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        transition: 'color 0.2s'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.color = 'var(--accent-primary)'}
                    onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
                    title="Attach image"
                >
                    <Image size={18} />
                </button>
            </div>

            <Modal
                isOpen={errorModal.isOpen}
                onClose={() => setErrorModal({ ...errorModal, isOpen: false })}
                title="Upload Error"
                footer={
                    <button
                        onClick={() => setErrorModal({ ...errorModal, isOpen: false })}
                        className="btn btn-primary"
                    >
                        OK
                    </button>
                }
            >
                <p>{errorModal.message}</p>
            </Modal>
        </>
    );
}
