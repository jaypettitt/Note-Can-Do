import { describe, expect, it } from 'vitest';
import { computeSmartDropSpacing, isSafeUrl, sanitizeUrl } from '../index';

describe('folio-editor sanitizeUrl', () => {
  it('allows http, https, mailto, anchors, relative paths, and bare domains', () => {
    expect(sanitizeUrl('https://example.com/docs')).toBe(
      'https://example.com/docs',
    );
    expect(sanitizeUrl('http://localhost:3000/test')).toBe(
      'http://localhost:3000/test',
    );
    expect(sanitizeUrl('mailto:hello@example.com')).toBe(
      'mailto:hello@example.com',
    );
    expect(sanitizeUrl('#heading-1')).toBe('#heading-1');
    expect(sanitizeUrl('/notes/welcome')).toBe('/notes/welcome');
    expect(sanitizeUrl('example.com')).toBe('https://example.com/');
  });

  it('blocks javascript, vbscript, data HTML/SVG, protocol-relative URLs, and obfuscated schemes', () => {
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('JaVaScRiPt:alert(1)')).toBe(false);
    expect(isSafeUrl('java\u0000script:alert(1)')).toBe(false);
    expect(isSafeUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBe(false);
    expect(isSafeUrl('//evil.example/payload')).toBe(false);
    expect(isSafeUrl('   ')).toBe(false);
  });
});

describe('folio-editor computeSmartDropSpacing', () => {
  it('adds natural single spaces between Latin words and avoids double spaces', () => {
    expect(computeSmartDropSpacing('a', 'b', 'word')).toEqual({
      needLeadingSpace: true,
      needTrailingSpace: true,
    });
    expect(computeSmartDropSpacing(' ', ' ', 'word')).toEqual({
      needLeadingSpace: false,
      needTrailingSpace: false,
    });
  });

  it('respects surrounding punctuation without inserting stray spaces', () => {
    expect(computeSmartDropSpacing('(', '.', 'phrase')).toEqual({
      needLeadingSpace: false,
      needTrailingSpace: false,
    });
    expect(computeSmartDropSpacing('a', '!', 'phrase')).toEqual({
      needLeadingSpace: true,
      needTrailingSpace: false,
    });
  });

  it('skips spaces for non-space-delimited scripts like CJK and Thai', () => {
    expect(computeSmartDropSpacing('漢', '字', '語')).toEqual({
      needLeadingSpace: false,
      needTrailingSpace: false,
    });
    expect(computeSmartDropSpacing('a', 'b', '日本語')).toEqual({
      needLeadingSpace: false,
      needTrailingSpace: false,
    });
  });
});
