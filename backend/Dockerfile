FROM public.ecr.aws/lambda/python:3.12
COPY requirements-solver.txt /tmp/requirements-solver.txt
RUN pip install --no-cache-dir --requirement /tmp/requirements-solver.txt --target "${LAMBDA_TASK_ROOT}"
COPY src/ ${LAMBDA_TASK_ROOT}/
CMD ["workflow_handler.lambda_handler"]
