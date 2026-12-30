# @vestlang/linter

## 0.1.2

### Patch Changes

- @vestlang/dsl@0.1.2
- @vestlang/types@0.1.2
- @vestlang/normalizer@0.1.2
- @vestlang/walk@0.1.1
- @vestlang/conditions@0.1.1
- @vestlang/utils@0.1.1

## 0.1.1

### Patch Changes

- 8f4f3f9: Prepare packages for publishing to GitHub Package Registry
  - Updated all publishConfig to target GitHub Package Registry consistently
  - Updated exports to put types condition first for proper module resolution
  - Added files fields to ensure only dist is published
  - Updated tsconfig for NodeNext module resolution compatibility
  - Added .js extensions to imports for NodeNext consumers
  - Moved @vestlang/\* from devDependencies to dependencies in facade for type resolution

- Updated dependencies [8f4f3f9]
  - @vestlang/types@0.1.1
  - @vestlang/dsl@0.1.1
  - @vestlang/normalizer@0.1.1
