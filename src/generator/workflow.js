import { imageAddress, isOnGitHub } from '../utils/imageAddress.js'

// A GitHub Actions workflow, or null when the image does not live on GitHub.
export function generateWorkflow(config) {
  if (!isOnGitHub(config)) return null
  return `# Builds the image and publishes it where your machines look for updates.
name: Build image

on:
  push:
    branches: [main]
  schedule:
    # Every Monday, to pick up security fixes from the base image and packages.
    # In a public repository, GitHub stops this after 60 days without a commit.
    - cron: '23 3 * * 1'
  workflow_dispatch:

permissions:
  contents: read
  packages: write

concurrency:
  group: build-image

env:
  IMAGE: ${imageAddress(config)}

jobs:
  build:
    # For ARM machines use ubuntu-26.04-arm
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7

      - name: Build
        run: sudo podman build --net=host -t "$IMAGE" .

      - name: Publish
        env:
          TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          echo "$TOKEN" | sudo podman login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
          sudo podman push "$IMAGE"
`
}

// The wizard's private SSH keys are saved next to these files and must never be published.
export function generateGitignore() {
  return 'id_ed25519_*\noutput/\n'
}
