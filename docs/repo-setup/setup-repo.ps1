# Run ONCE by the repository owner, in the project folder, with the GitHub CLI logged in (gh auth status).
# Adapted from the commands that protected SmartProcure_AI. NOT run for this repository yet: read every line first.
$repo = 'Nagarjundas1994-AiAgents/ExpenseSentinel_AI'

# 1. Create the repository from the local folder and publish main and develop (the first commit goes straight to main: no rules yet)
git init -b main; git add -A; git commit -m "chore: initial commit (governance, sprint 0 foundation)"
gh repo create $repo --private --source . --remote origin --push
git switch -c develop; git push -u origin develop
gh repo edit $repo --default-branch develop

# 2. Merge rules: squash for features, merge commit for releases, no rebase; clean up branches; allow auto-merge and "update branch"
gh api -X PATCH repos/$repo -F allow_squash_merge=true -F allow_merge_commit=true -F allow_rebase_merge=false -F delete_branch_on_merge=true -F allow_auto_merge=true -F allow_update_branch=true

# 3. Security: Dependabot alerts and updates, secret scanning with push protection, read-only workflow token
gh api -X PUT repos/$repo/vulnerability-alerts
gh api -X PUT repos/$repo/automated-security-fixes
gh api -X PATCH repos/$repo -f 'security_and_analysis[secret_scanning][status]=enabled' -f 'security_and_analysis[secret_scanning_push_protection][status]=enabled'
gh api -X PUT repos/$repo/actions/permissions/workflow -f default_workflow_permissions=read

# 4. Wait until the workflow "ci" has run once on develop (Actions tab), THEN protect the branches and the release tags.
#    The ruleset requires the status check "ci"; a check that never ran cannot be required.
gh api -X POST repos/$repo/rulesets --input docs/repo-setup/ruleset-branches.json
gh api -X POST repos/$repo/rulesets --input docs/repo-setup/ruleset-tags.json
