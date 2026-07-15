import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './card';

describe('Card', () => {
  it('renders header, title, description, and content together', () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Money Snapshot</CardTitle>
          <CardDescription>Where every taka currently sits</CardDescription>
        </CardHeader>
        <CardContent>Content</CardContent>
      </Card>,
    );
    expect(screen.getByText('Money Snapshot')).toBeInTheDocument();
    expect(screen.getByText('Where every taka currently sits')).toBeInTheDocument();
    expect(screen.getByText('Content')).toBeInTheDocument();
  });
});
