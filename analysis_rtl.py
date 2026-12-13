"""Elaborated signal dependencies for a flat set of SystemVerilog files."""


def dependencies(files):
    try:
        import pyslang as sv
    except ImportError:
        raise ValueError("Install requirements.txt for the Slang graph.")
    c = sv.Compilation()
    for name, text in files.items():
        c.addSyntaxTree(sv.SyntaxTree.fromText(text, name=name))
    root = c.getRoot()
    errors = [str(d.code) for d in c.getAllDiagnostics() if d.isError()]
    if errors:
        raise ValueError("Elaboration failed: " + ", ".join(errors[:5]))
    edges = set()
    sites = set()

    def record(node, signals):
        loc = node.sourceRange.start
        name = str(c.sourceManager.getFileName(loc))
        if name in files:
            for signal in signals:
                sites.add((signal, name, c.sourceManager.getLineNumber(loc)))

    def refs(node):
        names = set()
        if node is not None:

            def collect(n):
                if isinstance(n, sv.NamedValueExpression):
                    names.add(n.symbol.hierarchicalPath)

            node.visit(collect)
        return names

    def targets(expr):
        if isinstance(expr, (sv.ElementSelectExpression, sv.RangeSelectExpression)):
            return targets(expr.value)
        if isinstance(expr, sv.ConcatenationExpression):
            return set().union(*(targets(x) for x in expr.operands))
        return refs(expr)

    def connect(sources, targets, kind):
        for u in sources:
            for v in targets:
                if u and v:
                    edges.add((u, v, kind))
                if len(edges) > 2500:
                    raise ValueError("Graph exceeds 2500 edges. Use a smaller design.")

    def visit(n):
        if isinstance(n, sv.InstanceSymbol):
            for p in n.portConnections:
                port = {p.port.hierarchicalPath}
                other = refs(p.expression)
                if p.port.direction == sv.ArgumentDirection.In:
                    connect(other, port, "input")
                else:
                    connect(port, other, "output")
        if isinstance(n, sv.AssignmentExpression) and n.syntax is not None:
            record(n, targets(n.left))
            connect(refs(n.left) - targets(n.left), targets(n.left), "index")
            connect(
                refs(n.right),
                targets(n.left),
                "register" if n.isNonBlocking else "data",
            )
        if (
            isinstance(n, (sv.NetSymbol, sv.VariableSymbol))
            and n.initializer is not None
        ):
            connect(
                refs(n.initializer),
                {n.hierarchicalPath},
                "initial" if isinstance(n, sv.VariableSymbol) else "data",
            )
        if isinstance(
            n, (sv.ConditionalStatement, sv.CaseStatement, sv.TimedStatement)
        ):
            controls = set()
            if isinstance(n, sv.TimedStatement):
                controls = refs(n.timing)
            elif isinstance(n, sv.CaseStatement):
                controls = refs(n.expr)
            else:
                for cond in n.conditions:
                    controls.update(refs(cond.expr))

            def writes(a):
                if isinstance(a, sv.AssignmentExpression):
                    record(n, targets(a.left))
                    connect(
                        controls,
                        targets(a.left),
                        "event" if isinstance(n, sv.TimedStatement) else "control",
                    )

            n.visit(writes)

    root.visit(visit)
    return dict(
        edges=sorted(edges),
        sites=sorted(sites),
        roots=[i.name for i in root.topInstances],
    )


def upstream(files, signal):
    """Walk backwards from any root port matching the first failed check."""
    from collections import defaultdict, deque

    graph = dependencies(files)
    drivers = defaultdict(set)
    for src, dst, _ in graph["edges"]:
        drivers[dst].add(src)
    paths = {}
    todo = deque([root + "." + signal] for root in graph["roots"])
    while todo:
        path = todo.popleft()
        if path[-1] in paths:
            continue
        paths[path[-1]] = path
        for node in sorted(drivers[path[-1]]):
            todo.append(path + [node])
    ranked = {}
    for node, file, line in graph["sites"]:
        if node in paths:
            key = (file, line)
            if key not in ranked or len(paths[node]) < len(ranked[key]):
                ranked[key] = paths[node]
    return dict(sorted(ranked.items(), key=lambda item: len(item[1])))
